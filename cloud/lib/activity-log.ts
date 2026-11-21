/** A saved inference result. Unknown fields are validated before aggregation. */
export interface ActivityRecord {
  id?: unknown;
  label?: unknown;
  source?: unknown;
  created_at?: unknown;
  windowStartAt?: unknown;
  windowEndAt?: unknown;
  timingBasis?: unknown;
}

export interface ActivitySegment {
  id: string;
  label: string;
  startAt: string;
  endAt: string;
  /** Sum of observed window coverage; short gaps are never included. */
  durationSeconds: number;
  source: string;
  sampleCount: number;
  timingBasis: string;
}

export interface ActivityTotal {
  label: string;
  source: string;
  timingBasis: string;
  durationSeconds: number;
}

export interface ActivityLog {
  segments: ActivitySegment[];
  totals: ActivityTotal[];
  coverage: {
    startAt: string | null;
    endAt: string | null;
    observedSeconds: number;
  };
  note: string;
}

interface Window {
  start: number;
  end: number;
  label: string;
  source: string;
  timingBasis: string;
  key: string;
}

interface InternalSegment extends ActivitySegment {
  start: number;
  end: number;
  observedMs: number;
}

const HISTORY_LIMIT = 500;
// Group successive reports of the same behavior for display. The duration
// below still sums observed coverage only; reporting gaps add no time.
const MERGE_GAP_MS = 60_000;

function timestamp(value: unknown): number | null {
  // A timezone is mandatory: a server's local timezone must not alter the log.
  if (typeof value !== "string" || !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function nonempty(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function windowOrder(a: Window, b: Window): number {
  return a.start - b.start || a.end - b.end || compare(a.key, b.key);
}

/**
 * Build an observation log, not an interpolation of the dog's entire day.
 * Within each source, an earlier-starting window wins overlapping time. Ties
 * prefer the earlier end, then a stable key, so input ordering has no effect.
 * Independent sources remain separate in totals; coverage is their time union.
 */
export function buildActivityLog(records: readonly ActivityRecord[]): ActivityLog {
  const valid: Window[] = [];
  for (const record of records) {
    if (!record || typeof record !== "object") continue;
    const start = timestamp(record.windowStartAt);
    const end = timestamp(record.windowEndAt);
    const label = nonempty(record.label);
    const source = nonempty(record.source);
    if (start === null || end === null || start >= end || !label || !source) continue;
    const timingBasis = nonempty(record.timingBasis) ?? "unspecified";
    const key = JSON.stringify([source, timingBasis, label, nonempty(record.id), nonempty(record.created_at)]);
    valid.push({ start, end, label, source, timingBasis, key });
  }

  // Keep the newest valid windows, even if the caller supplied unordered rows.
  const windows = valid.sort((a, b) => a.end - b.end || windowOrder(a, b)).slice(-HISTORY_LIMIT);
  const bySource = new Map<string, Window[]>();
  for (const window of windows) {
    const list = bySource.get(window.source) ?? [];
    list.push(window);
    bySource.set(window.source, list);
  }

  const segments: InternalSegment[] = [];
  const observedIntervals: Array<{ start: number; end: number }> = [];
  for (const [source, sourceWindows] of bySource) {
    let coveredUntil = -Infinity;
    let previous: InternalSegment | undefined;
    for (const window of sourceWindows.sort(windowOrder)) {
      const start = Math.max(window.start, coveredUntil);
      if (start >= window.end) continue;
      const observedMs = window.end - start;
      observedIntervals.push({ start, end: window.end });
      coveredUntil = window.end;
      if (previous && previous.label === window.label && previous.timingBasis === window.timingBasis
        && start - previous.end <= MERGE_GAP_MS) {
        previous.end = window.end;
        previous.endAt = new Date(window.end).toISOString();
        previous.observedMs += observedMs;
        previous.durationSeconds = previous.observedMs / 1000;
        previous.sampleCount += 1;
      } else {
        previous = {
          id: `activity:${encodeURIComponent(source)}:${encodeURIComponent(window.timingBasis)}:${start}:${encodeURIComponent(window.label)}`,
          label: window.label,
          startAt: new Date(start).toISOString(),
          endAt: new Date(window.end).toISOString(),
          durationSeconds: observedMs / 1000,
          source,
          sampleCount: 1,
          timingBasis: window.timingBasis,
          start,
          end: window.end,
          observedMs,
        };
        segments.push(previous);
      }
    }
  }

  const totalsByKey = new Map<string, ActivityTotal & { observedMs: number }>();
  for (const segment of segments) {
    const key = JSON.stringify([segment.source, segment.timingBasis, segment.label]);
    const total = totalsByKey.get(key) ?? {
      label: segment.label, source: segment.source, timingBasis: segment.timingBasis,
      durationSeconds: 0, observedMs: 0,
    };
    total.observedMs += segment.observedMs;
    total.durationSeconds = total.observedMs / 1000;
    totalsByKey.set(key, total);
  }

  let observedMs = 0;
  let unionStart: number | null = null;
  let unionEnd: number | null = null;
  let coverageStart: number | null = null;
  let coverageEnd: number | null = null;
  for (const interval of observedIntervals.sort((a, b) => a.start - b.start || a.end - b.end)) {
    coverageStart ??= interval.start;
    coverageEnd = Math.max(coverageEnd ?? interval.end, interval.end);
    if (unionEnd !== null && unionStart !== null && interval.start <= unionEnd) {
      unionEnd = Math.max(unionEnd, interval.end);
    } else {
      if (unionEnd !== null && unionStart !== null) observedMs += unionEnd - unionStart;
      unionStart = interval.start;
      unionEnd = interval.end;
    }
  }
  if (unionEnd !== null && unionStart !== null) observedMs += unionEnd - unionStart;

  return {
    segments: segments.sort((a, b) => a.start - b.start || compare(a.source, b.source) || compare(a.id, b.id))
      .map(({ start: _start, end: _end, observedMs: _observedMs, ...segment }) => segment),
    totals: [...totalsByKey.values()]
      .sort((a, b) => compare(a.source, b.source) || compare(a.timingBasis, b.timingBasis) || compare(a.label, b.label))
      .map(({ observedMs: _observedMs, ...total }) => total),
    coverage: {
      startAt: coverageStart === null ? null : new Date(coverageStart).toISOString(),
      endAt: coverageEnd === null ? null : new Date(coverageEnd).toISOString(),
      observedSeconds: observedMs / 1000,
    },
    note: "Observed inference windows only (up to 500 recent records); gaps are unknown and excluded from duration. Sources and timing bases are separate in totals. server_received is request receipt time, not verified capture time. Legacy results without window timestamps are omitted.",
  };
}

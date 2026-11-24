import type { StoredTelemetry } from "./paw-contract";
import type { GpsSession } from "./gps-store";
export type GpsHistory = {
  records: StoredTelemetry[]; total: number; fix_count: number; start_at: string | null; end_at: string | null;
  sessions: GpsSession[]; snapshot_at: string; next_cursor: string | null;
};
async function read(url: string, signal: AbortSignal): Promise<GpsHistory> {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Unable to load GPS history (${response.status}).`);
  return response.json();
}
// Table pagination must never shorten the route. Read every server page for
// the selected boot, retaining the server's receipt-time snapshot cursor.
export async function loadGpsRecording(selection: string, allSources: boolean, signal: AbortSignal,
  progress?: (count: number, total: number) => void): Promise<GpsHistory> {
  const query = new URLSearchParams({ source: allSources ? "all" : "device", limit: "1000" });
  if (!selection) {
    const metadataQuery = new URLSearchParams(query); metadataQuery.set("limit", "1");
    const metadata = await read(`/api/v1/gps?${metadataQuery}`, signal);
    if (!metadata.sessions.length) return metadata;
    query.set("boot", metadata.sessions[0].boot_id);
  } else if (selection !== "*") query.set("boot", selection);
  let page = await read(`/api/v1/gps?${query}`, signal);
  const result = { ...page, records: [...page.records] };
  const seen = new Set<string>();
  progress?.(result.records.length, result.total);
  while (page.next_cursor) {
    if (seen.has(page.next_cursor)) throw new Error("GPS history cursor repeated. Refresh to retry.");
    seen.add(page.next_cursor);
    query.set("cursor", page.next_cursor);
    page = await read(`/api/v1/gps?${query}`, signal);
    result.records.push(...page.records);
    progress?.(result.records.length, result.total);
  }
  return { ...result, next_cursor: null };
}

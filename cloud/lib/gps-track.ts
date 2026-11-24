export type GpsTrackRecord = { id: string; boot_id: string; seq: number; recorded_at: string | null; received_at: string; source: string;
  sensors: { gps: { valid: boolean; latitude: number | null; longitude: number | null } } };
export const captureTime = (record: Pick<GpsTrackRecord, "recorded_at" | "received_at">) => Date.parse(record.recorded_at ?? record.received_at);
export function gpsTrack<T extends GpsTrackRecord>(records: T[]) {
  const rows = [...records].sort((a, b) => captureTime(a) - captureTime(b) || a.boot_id.localeCompare(b.boot_id) || a.seq - b.seq || a.id.localeCompare(b.id));
  const fixes = rows.filter(r => r.sensors.gps.valid && r.sensors.gps.latitude !== null && r.sensors.gps.longitude !== null);
  const gapLinks: { from: T; to: T; gapMs: number; reason: "time_gap" | "no_fix" }[] = [];
  if (!fixes.length) return { fixes, segments: [] as T[][], gapLinks, distanceMeters: 0 };
  const segments: T[][] = [];
  let previous: T | null = null, lastFix: T | null = null, distanceMeters = 0;
  for (const record of rows) {
    const gps = record.sensors.gps;
    if (!gps.valid || gps.latitude === null || gps.longitude === null) { previous = null; continue; }
    const gap = previous ? captureTime(record) - captureTime(previous) : Infinity;
    const join = previous && previous.boot_id === record.boot_id && previous.source === record.source && gap >= 0 && gap <= 30000;
    if (join) {
      const a = previous!.sensors.gps, rad = Math.PI / 180;
      const dLat = (gps.latitude - a.latitude!) * rad, dLon = (gps.longitude - a.longitude!) * rad;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude! * rad) * Math.cos(gps.latitude * rad) * Math.sin(dLon / 2) ** 2;
      distanceMeters += 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
      segments.at(-1)!.push(record);
    } else {
      segments.push([record]);
      // Connect reported endpoints visually without inventing samples or
      // treating an unobserved straight-line gap as measured travel distance.
      if (lastFix && lastFix.boot_id === record.boot_id && lastFix.source === record.source) {
        const gapMs = captureTime(record) - captureTime(lastFix);
        if (gapMs >= 0) gapLinks.push({ from: lastFix, to: record, gapMs,
          reason: previous ? "time_gap" : "no_fix" });
      }
    }
    previous = record;
    lastFix = record;
  }
  return { fixes, segments, gapLinks, distanceMeters };
}

export function projectGps(fixes: GpsTrackRecord[], width = 900, height = 450, padding = 48) {
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const row of fixes) {
    const { latitude: lat, longitude: lon } = row.sensors.gps;
    if (lat === null || lon === null) continue;
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
  }
  if (!fixes.length) return (_row: GpsTrackRecord) => [width / 2, height / 2] as const;
  const cos = Math.max(.000001, Math.cos((minLat + maxLat) / 2 * Math.PI / 180));
  const spanX = Math.max((maxLon - minLon) * cos, .00001), spanY = Math.max(maxLat - minLat, .00001);
  const scale = Math.min((width - 2 * padding) / spanX, (height - 2 * padding) / spanY);
  return (row: GpsTrackRecord) => [
    width / 2 + (row.sensors.gps.longitude! - (minLon + maxLon) / 2) * cos * scale,
    height / 2 - (row.sensors.gps.latitude! - (minLat + maxLat) / 2) * scale,
  ] as const;
}

// Display-only, centered three-point coordinate median. Keep original records,
// recording boundaries and segment endpoints intact; never smooth across a gap.
export function denoiseGps<T extends GpsTrackRecord>(records: T[]): T[] {
  const filtered = new Map<string, T>();
  const median = (a: number, b: number, c: number) => [a, b, c].sort((x, y) => x - y)[1];
  for (const segment of gpsTrack(records).segments) {
    for (let i = 1; i < segment.length - 1; ++i) {
      const row = segment[i], before = segment[i - 1].sensors.gps, after = segment[i + 1].sensors.gps;
      filtered.set(row.id, { ...row, sensors: { ...row.sensors, gps: { ...row.sensors.gps,
        latitude: median(before.latitude!, row.sensors.gps.latitude!, after.latitude!),
        longitude: median(before.longitude!, row.sensors.gps.longitude!, after.longitude!),
      } } });
    }
  }
  return records.map(row => filtered.get(row.id) ?? row);
}

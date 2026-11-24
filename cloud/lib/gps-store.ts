import { env } from "cloudflare:workers";
import { ApiError } from "./paw-http";
import { DEVICE_ID, type StoredTelemetry } from "./paw-contract";

const TIME = "julianday(COALESCE(t.recorded_at,t.received_at))";
const FIX = "json_extract(t.body_json,'$.sensors.gps.valid')=1";
type Row = { id: string; body_json: string; received_at: string; time_order: number };
export type GpsSession = { boot_id: string; records: number; fixes: number; start_at: string; end_at: string; sources: string };
export type GpsQuery = { boot: string | null; source: "device" | "all"; limit: number; cursor: string | null };
type Cursor = [number, string, string | null, "device" | "all", string];

function db(): D1Database {
  if (!env.DB) throw new ApiError(503, "storage_not_configured", "The Site database has not been connected.");
  return env.DB;
}
function invalid(message: string): never { throw new ApiError(400, "invalid_gps_query", message); }
export function gpsQuery(params: URLSearchParams): GpsQuery {
  const boot = params.get("boot") || null, source = params.get("source") || "device";
  const limit = params.has("limit") ? Number(params.get("limit")) : 500;
  const cursor = params.get("cursor") || null;
  if (boot && !/^[A-Za-z0-9_-]{1,80}$/.test(boot)) invalid("Invalid recording boot ID.");
  if (source !== "device" && source !== "all") invalid("Source must be device or all.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) invalid("Page size must be between 1 and 1000.");
  if (cursor && (cursor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(cursor))) invalid("Invalid history cursor.");
  return { boot, source, limit, cursor };
}
function decode(query: GpsQuery): Cursor | null {
  if (!query.cursor) return null;
  try {
    const c: unknown = JSON.parse(atob(query.cursor.replaceAll("-", "+").replaceAll("_", "/")));
    if (!Array.isArray(c) || c.length !== 5 || typeof c[0] !== "number" || !Number.isFinite(c[0]) ||
      typeof c[1] !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(c[1]) || c[2] !== query.boot || c[3] !== query.source ||
      typeof c[4] !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(c[4]) || !Number.isFinite(Date.parse(c[4]))) {
      invalid("The history cursor does not match this recording and source.");
    }
    return c as Cursor;
  } catch { return invalid("Invalid history cursor. Refresh the recording to start again."); }
}
function encode(cursor: Cursor): string { return btoa(JSON.stringify(cursor)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); }
function scope(query: GpsQuery, snapshot: string, selected: boolean) {
  // Materialize the boot/source set once. A correlated EXISTS can be flattened
  // into a quadratic join by SQLite when a recording has thousands of fixes.
  const where = ["t.device_id=?", "t.received_at<=?", `(t.boot_id,t.source) IN (
    SELECT g.boot_id,g.source FROM paw_telemetry g INDEXED BY paw_gps_boot_index
    WHERE g.device_id=? AND g.received_at<=? AND json_extract(g.body_json,'$.sensors.gps.valid')=1
    GROUP BY g.boot_id,g.source)`];
  const args: (string | number)[] = [DEVICE_ID, snapshot, DEVICE_ID, snapshot];
  if (query.source === "device") { where.push("t.source=?"); args.push("device"); }
  if (selected && query.boot) { where.push("t.boot_id=?"); args.push(query.boot); }
  return { where: where.join(" AND "), args };
}
function stored(row: Row): StoredTelemetry {
  return { ...JSON.parse(row.body_json), id: row.id, received_at: row.received_at };
}

export async function readGpsLog(query: GpsQuery) {
  const database = db(), cursor = decode(query);
  const snapshot = cursor?.[4] ?? new Date().toISOString();
  const selected = scope(query, snapshot, true), all = scope(query, snapshot, false);
  const after = cursor ? ` AND (${TIME}>? OR (${TIME}=? AND t.id>?))` : "";
  const pageArgs = [...selected.args, ...(cursor ? [cursor[0], cursor[0], cursor[1]] : []), query.limit + 1];
  const [page, summary, sessions] = await Promise.all([
    database.prepare(`SELECT t.id,t.body_json,t.received_at,${TIME} AS time_order FROM paw_telemetry t
      WHERE ${selected.where}${after} ORDER BY ${TIME},t.id LIMIT ?`).bind(...pageArgs).all<Row>(),
    database.prepare(`SELECT COUNT(*) AS records,SUM(CASE WHEN ${FIX} THEN 1 ELSE 0 END) AS fixes,
      strftime('%Y-%m-%dT%H:%M:%fZ',MIN(CASE WHEN ${FIX} THEN ${TIME} END)) AS start_at,
      strftime('%Y-%m-%dT%H:%M:%fZ',MAX(CASE WHEN ${FIX} THEN ${TIME} END)) AS end_at
      FROM paw_telemetry t WHERE ${selected.where}`).bind(...selected.args)
      .first<{ records: number; fixes: number | null; start_at: string | null; end_at: string | null }>(),
    database.prepare(`SELECT t.boot_id,COUNT(*) AS records,SUM(CASE WHEN ${FIX} THEN 1 ELSE 0 END) AS fixes,
      strftime('%Y-%m-%dT%H:%M:%fZ',MIN(CASE WHEN ${FIX} THEN ${TIME} END)) AS start_at,
      strftime('%Y-%m-%dT%H:%M:%fZ',MAX(CASE WHEN ${FIX} THEN ${TIME} END)) AS end_at,
      group_concat(DISTINCT t.source) AS sources FROM paw_telemetry t WHERE ${all.where}
      GROUP BY t.boot_id ORDER BY MAX(CASE WHEN ${FIX} THEN ${TIME} END) DESC,t.boot_id`)
      .bind(...all.args).all<GpsSession>(),
  ]);
  const rows = page.results.slice(0, query.limit), last = rows.at(-1);
  return {
    records: rows.map(stored), total: summary?.records ?? 0, fix_count: summary?.fixes ?? 0,
    start_at: summary?.start_at ?? null, end_at: summary?.end_at ?? null,
    sessions: sessions.results, snapshot_at: snapshot,
    next_cursor: page.results.length > query.limit && last
      ? encode([last.time_order, last.id, query.boot, query.source, snapshot]) : null,
    retention: "GPS recordings are saved independently of the rolling dashboard window.",
  };
}

const csvCell = (value: unknown) => {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
};
export async function exportGps(query: GpsQuery): Promise<Response> {
  let page = await readGpsLog({ ...query, limit: 1000, cursor: null });
  const encoder = new TextEncoder();
  let header = true;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const lines: string[] = [];
      if (header) {
        lines.push("id,device_id,boot_id,seq,source,gps_valid,recorded_at,received_at,effective_at,time_basis,latitude,longitude,uptime_ms");
        header = false;
      }
      for (const record of page.records) {
        const gps = record.sensors.gps;
        lines.push([record.id, record.device_id, record.boot_id, record.seq, record.source, gps.valid,
          record.recorded_at, record.received_at, new Date(record.recorded_at ?? record.received_at).toISOString(),
          record.recorded_at ? "capture" : "received", gps.latitude, gps.longitude, record.uptime_ms].map(csvCell).join(","));
      }
      controller.enqueue(encoder.encode(lines.join("\r\n") + "\r\n"));
      if (!page.next_cursor) { controller.close(); return; }
      page = await readGpsLog({ ...query, limit: 1000, cursor: page.next_cursor });
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store",
    "Content-Disposition": 'attachment; filename="paw-pulse-complete-gps.csv"' } });
}

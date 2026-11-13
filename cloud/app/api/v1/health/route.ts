export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ status: "ok", application: "Paw Pulse", schema_version: 1,
    server_time: new Date().toISOString(), device_id: "paw-collar-01",
    model: "dog-movement-cnn-lstm-v1", telemetry_interval_ms: 1000 },
    { headers: { "Cache-Control": "no-store" } });
}

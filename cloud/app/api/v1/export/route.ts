import { api } from "../../../../lib/paw-http";
import { exportTelemetry } from "../../../../lib/paw-store";
export const dynamic = "force-dynamic";
export async function GET() {
  return api(async () => new Response(await exportTelemetry(), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="paw-pulse-telemetry.csv"', "Cache-Control": "no-store" },
  }));
}

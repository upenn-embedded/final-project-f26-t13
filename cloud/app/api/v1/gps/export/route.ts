import { api } from "../../../../../lib/paw-http";
import { exportGps, gpsQuery } from "../../../../../lib/gps-store";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return api(async () => exportGps(gpsQuery(new URL(request.url).searchParams)));
}

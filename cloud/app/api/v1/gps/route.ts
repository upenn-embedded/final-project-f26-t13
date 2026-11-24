import { api, json } from "../../../../lib/paw-http";
import { gpsQuery, readGpsLog } from "../../../../lib/gps-store";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return api(async () => json(await readGpsLog(gpsQuery(new URL(request.url).searchParams))));
}

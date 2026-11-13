import { telemetrySchema } from "../../../../lib/paw-contract";
import { api, json, readJson, requireDeviceOrOwnerMutation } from "../../../../lib/paw-http";
import { acceptTelemetry } from "../../../../lib/paw-store";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return api(async () => {
    await requireDeviceOrOwnerMutation(request);
    return json(await acceptTelemetry(telemetrySchema.parse(await readJson(request))));
  });
}

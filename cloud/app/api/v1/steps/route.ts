import { api, json, readJson, requireDeviceOrOwnerMutation } from "@/lib/paw-http";
import { stepBatchSchema } from "@/lib/step-contract";
import { acceptStepBatch, readStepCounter } from "@/lib/step-store";
export const dynamic = "force-dynamic";
export async function GET() { return api(async () => json(await readStepCounter())); }
export async function POST(request: Request) {
  return api(async () => {
    await requireDeviceOrOwnerMutation(request);
    const input = stepBatchSchema.parse(await readJson(request, 196608));
    return json(await acceptStepBatch(input));
  });
}

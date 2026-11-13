import { commandSchema } from "../../../../lib/paw-contract";
import { api, json, readJson, requireBrowserMutation } from "../../../../lib/paw-http";
import { queueCommand } from "../../../../lib/paw-store";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return api(async () => {
    await requireBrowserMutation(request);
    return json(await queueCommand(commandSchema.parse(await readJson(request))), 201);
  });
}

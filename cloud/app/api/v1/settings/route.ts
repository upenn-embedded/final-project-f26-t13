import { settingsSchema } from "../../../../lib/paw-contract";
import { api, json, readJson, requireBrowserMutation } from "../../../../lib/paw-http";
import { getSettings, saveSettings } from "../../../../lib/paw-store";
export const dynamic = "force-dynamic";
export async function GET() { return api(async () => json(await getSettings())); }
export async function POST(request: Request) {
  return api(async () => {
    await requireBrowserMutation(request);
    return json(await saveSettings(settingsSchema.parse(await readJson(request))));
  });
}
export const PATCH = POST;

import { api, json, requireBrowserMutation } from "../../../../../../lib/paw-http";
import { acknowledgeAlert } from "../../../../../../lib/paw-store";
export const dynamic = "force-dynamic";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    await requireBrowserMutation(request);
    const { id } = await context.params;
    await acknowledgeAlert(id);
    return json({ acknowledged: true, id });
  });
}

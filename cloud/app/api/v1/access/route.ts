import { getChatGPTUser } from "../../../../app/chatgpt-auth";
import { isSiteOwner, json } from "../../../../lib/paw-http";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getChatGPTUser();
  return json({ canManage: isSiteOwner(user), signedIn: user !== null, signInPath: "/signin-with-chatgpt?return_to=%2F" });
}

import { z } from "zod";
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../app/chatgpt-auth";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson(request: Request, maximumBytes = 16384): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new ApiError(415, "json_required", "Send Content-Type: application/json.");
  }
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maximumBytes) throw new ApiError(413, "body_too_large", "Request body is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_json", "A JSON body is required.");
  const pieces: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximumBytes) {
        await reader.cancel();
        throw new ApiError(413, "body_too_large", "Request body is too large.");
      }
      pieces.push(value);
    }
  } finally { reader.releaseLock(); }
  const data = new Uint8Array(length);
  let offset = 0;
  for (const piece of pieces) { data.set(piece, offset); offset += piece.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(data)); }
  catch { throw new ApiError(400, "invalid_json", "The body is not valid JSON."); }
}

export async function requireBrowserMutation(request: Request): Promise<void> {
  const user = await getChatGPTUser();
  if (!user) throw new ApiError(401, "sign_in_required", "Sign in to change dashboard settings or issue commands.");
  if (!env.PAW_OWNER_EMAIL?.trim()) throw new ApiError(503, "owner_not_configured", "Owner authorization is not configured.");
  if (!isSiteOwner(user)) throw new ApiError(403, "owner_required", "Only the Site owner can make changes or issue commands.");
  const origin = request.headers.get("origin");
  const siteOrigin = new URL(request.url).origin;
  if (!origin || origin !== siteOrigin) throw new ApiError(403, "origin_mismatch", "Use the dashboard on this Site to make this change.");
}

export function isSiteOwner(user: { email: string } | null): boolean {
  const owner = env.PAW_OWNER_EMAIL?.trim().toLowerCase();
  return Boolean(owner && user && user.email.trim().toLowerCase() === owner);
}

async function constantTimeTokenMatch(candidate: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(left), b = new Uint8Array(right);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

/** Public reads never imply device-write access. Platform bypass tokens are not device keys. */
export async function requireDeviceOrOwnerMutation(request: Request): Promise<void> {
  requireTelemetryOrigin(request);
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    const configured = env.PAW_DEVICE_API_KEY;
    if (!configured || configured.length < 32) throw new ApiError(503, "device_auth_not_configured", "Device authentication is not configured.");
    const match = /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(authorization);
    if (!match || !(await constantTimeTokenMatch(match[1], configured))) {
      throw new ApiError(401, "invalid_device_key", "A valid device API key is required.");
    }
    return;
  }
  await requireBrowserMutation(request);
}

export function requireTelemetryOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    throw new ApiError(403, "origin_mismatch", "Cross-origin telemetry requests are not allowed.");
  }
}

export async function api(run: () => Promise<Response>): Promise<Response> {
  try { return await run(); }
  catch (error) {
    if (error instanceof ApiError) return json({ error: error.code, message: error.message }, error.status);
    if (error instanceof z.ZodError) return json({ error: "validation_failed", issues: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, 400);
    console.error("Paw Pulse API error:", error instanceof Error ? error.message : "Unknown failure");
    return json({ error: "storage_unavailable", message: "The cloud storage service is unavailable. Please retry." }, 503);
  }
}

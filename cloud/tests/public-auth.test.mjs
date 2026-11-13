import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../lib/paw-http.ts", import.meta.url), "utf8")
  .replace('import { z } from "zod";', `import { z } from ${JSON.stringify(pathToFileURL(require.resolve("zod")).href)};`)
  .replace('import { env } from "cloudflare:workers";', "const env = new Proxy({}, { get: (_, key) => globalThis.__pawAuthEnv[key] });")
  .replace('import { getChatGPTUser } from "../app/chatgpt-auth";', "async function getChatGPTUser() { return globalThis.__pawAuthUser; }");
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const auth = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
const origin = "https://paw-auth.test";
const testKey = "test_only_not_a_real_device_secret_0123456789";
const browserRequest = (requestOrigin = origin) => new Request(origin + "/api/v1/settings", {
  method: "POST", headers: requestOrigin ? { Origin: requestOrigin } : {},
});
const deviceRequest = (key = testKey, requestOrigin) => new Request(origin + "/api/v1/telemetry", {
  method: "POST", headers: { Authorization: `Bearer ${key}`, ...(requestOrigin ? { Origin: requestOrigin } : {}) },
});
const rejectsStatus = (operation, status) => assert.rejects(operation, error => error instanceof auth.ApiError && error.status === status);

beforeEach(() => {
  globalThis.__pawAuthEnv = { PAW_OWNER_EMAIL: "owner@example.test", PAW_DEVICE_API_KEY: testKey };
  globalThis.__pawAuthUser = null;
});

test("anonymous and non-owner visitors cannot make browser mutations", async () => {
  await rejectsStatus(() => auth.requireBrowserMutation(browserRequest()), 401);
  globalThis.__pawAuthUser = { email: "viewer@example.test" };
  await rejectsStatus(() => auth.requireBrowserMutation(browserRequest()), 403);
});

test("only the configured owner with same-origin intent can manage", async () => {
  globalThis.__pawAuthUser = { email: "OWNER@EXAMPLE.TEST" };
  await auth.requireBrowserMutation(browserRequest());
  await rejectsStatus(() => auth.requireBrowserMutation(browserRequest("https://other.test")), 403);
  await rejectsStatus(() => auth.requireBrowserMutation(browserRequest(null)), 403);
});

test("missing owner configuration fails closed", async () => {
  globalThis.__pawAuthUser = { email: "owner@example.test" };
  delete globalThis.__pawAuthEnv.PAW_OWNER_EMAIL;
  await rejectsStatus(() => auth.requireBrowserMutation(browserRequest()), 503);
  assert.equal(auth.isSiteOwner(globalThis.__pawAuthUser), false);
});

test("headless device needs the configured application API key", async () => {
  await auth.requireDeviceOrOwnerMutation(deviceRequest());
  await rejectsStatus(() => auth.requireDeviceOrOwnerMutation(deviceRequest(testKey + "x")), 401);
  await rejectsStatus(() => auth.requireDeviceOrOwnerMutation(new Request(origin + "/api/v1/telemetry", { method: "POST", headers: { "OAI-Sites-Authorization": "Bearer platform_token_is_not_device_access" } })), 401);
  await rejectsStatus(() => auth.requireDeviceOrOwnerMutation(deviceRequest(testKey, "https://other.test")), 403);
});

test("missing device configuration fails closed; owner replay remains authenticated", async () => {
  delete globalThis.__pawAuthEnv.PAW_DEVICE_API_KEY;
  await rejectsStatus(() => auth.requireDeviceOrOwnerMutation(deviceRequest()), 503);
  globalThis.__pawAuthUser = { email: "owner@example.test" };
  await auth.requireDeviceOrOwnerMutation(browserRequest());
});

test("public viewers cannot invoke mutating model or telemetry routes through a session", async () => {
  globalThis.__pawAuthUser = { email: "viewer@example.test" };
  await rejectsStatus(() => auth.requireDeviceOrOwnerMutation(browserRequest()), 403);
  assert.equal(auth.isSiteOwner(globalThis.__pawAuthUser), false);
  globalThis.__pawAuthUser = { email: "owner@example.test" };
  assert.equal(auth.isSiteOwner(globalThis.__pawAuthUser), true);
});

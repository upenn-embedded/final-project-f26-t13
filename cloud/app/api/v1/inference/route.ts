import { z } from "zod";
import { classifyActivity, createActivityState } from "@/lib/activity/activity-runtime.mjs";
import { DEVICE_ID } from "@/lib/paw-contract";
import { api, readJson, json, requireDeviceOrOwnerMutation } from "@/lib/paw-http";
import { saveInference } from "@/lib/paw-store";
import { createStepState, processStepBatch } from "@/lib/steps/step-runtime.mjs";

export const dynamic = "force-dynamic";

const acceleration = z.number().finite().min(-64).max(64);
const rotation = z.number().finite().min(-10000).max(10000);
const row = z.tuple([acceleration, acceleration, acceleration, rotation, rotation, rotation]);
const inputSchema = z.discriminatedUnion("sampleRateHz", [
  z.object({
    device_id: z.literal(DEVICE_ID), source: z.literal("replay"), sampleRateHz: z.literal(50),
    recorded_at: z.string().datetime({ offset: true }).optional(),
    samples: z.array(row).length(200),
  }).strict(),
  // Already flashed ESP32 sketches still send this separate simulation window.
  z.object({
    device_id: z.literal(DEVICE_ID), source: z.enum(["device", "replay", "simulation"]),
    sampleRateHz: z.literal(100), recorded_at: z.string().datetime({ offset: true }).optional(),
    samples: z.array(row).length(100), dogProfile: z.unknown().optional(), referenceMeanMetadata: z.boolean().optional(),
  }).strict(),
]);

export async function POST(request: Request) {
  return api(async () => {
    await requireDeviceOrOwnerMutation(request);
    const input = inputSchema.parse(await readJson(request, 32768));
    if (input.sampleRateHz === 100 && input.referenceMeanMetadata && input.source !== "simulation") {
      return Response.json({ error: "reference_metadata_is_simulation_only" }, { status: 400 });
    }
    const { samples, sampleRateHz } = input;
    const steps = processStepBatch(samples, sampleRateHz, createStepState(sampleRateHz));
    const { result } = classifyActivity(samples, sampleRateHz, createActivityState(sampleRateHz), steps.result);
    const now = new Date().toISOString();
    const windowEndAt = input.recorded_at ?? now;
    const observation = {
      ...result, device_id: DEVICE_ID, source: input.source,
      windowStartAt: new Date(Date.parse(windowEndAt) - samples.length / sampleRateHz * 1000).toISOString(),
      windowEndAt, timingBasis: input.recorded_at ? "device_recorded" : "server_received", created_at: now,
    };
    // The device's live activity is already recorded by /steps. The legacy
    // ESP response requires a numeric confidence field to acknowledge HTTP 200.
    if (sampleRateHz === 100) return json({ ...observation, confidence: 0, previewOnly: true });
    return json(await saveInference(observation));
  });
}

import { z } from "zod";
import { predictBehavior } from "@/lib/model/model-runtime.mjs";
import { saveInference } from "@/lib/paw-store";
import { DEVICE_ID } from "@/lib/paw-contract";
import { api, readJson, json, requireDeviceOrOwnerMutation } from "@/lib/paw-http";

export const dynamic = "force-dynamic";

const inputSchema = z.object({
  device_id: z.literal("paw-collar-01"),
  source: z.enum(["device", "replay", "simulation"]),
  // End of the 100-sample acquisition window, supplied by the collar/recording.
  recorded_at: z.string().datetime({ offset: true }).optional(),
  sampleRateHz: z.literal(100),
  samples: z.array(z.tuple([
    z.number().finite().min(-64).max(64),
    z.number().finite().min(-64).max(64),
    z.number().finite().min(-64).max(64),
    z.number().finite().min(-10000).max(10000),
    z.number().finite().min(-10000).max(10000),
    z.number().finite().min(-10000).max(10000),
  ])).length(100),
  dogProfile: z.object({
    weightKg: z.number().finite().positive().max(120),
    ageMonths: z.number().finite().min(0).max(360),
    breed: z.string().min(1).max(80),
    gender: z.union([z.literal(1), z.literal(2)]),
    neuteringStatus: z.union([z.literal(0), z.literal(1)]),
  }).strict().optional(),
  referenceMeanMetadata: z.boolean().optional(),
}).strict();

export async function POST(request: Request) {
  return api(async () => {
  await requireDeviceOrOwnerMutation(request);
  const input = inputSchema.parse(await readJson(request, 32768));
  if (input.referenceMeanMetadata && input.source !== "simulation") {
    return Response.json({ error: "reference_metadata_is_simulation_only" }, { status: 400 });
  }
  let prediction;
  try {
    prediction = predictBehavior(input);
  } catch (error) {
    return Response.json({ error: "model_input_rejected", message: error instanceof Error ? error.message : "Invalid model input." }, { status: 400 });
  }
  const windowEndAt = input.recorded_at ?? new Date().toISOString();
  const result = {
    ...prediction,
    // Workers may hold performance.now() fixed during synchronous CPU work.
    // A zero delta is unavailable timing, not zero-cost inference.
    processingMs: prediction.processingMs > 0 ? prediction.processingMs : null,
    timingNote: prediction.processingMs > 0 ? "Runtime clock measurement." : "This runtime did not expose a usable inference duration.",
    device_id: DEVICE_ID,
    source: input.source,
    windowStartAt: new Date(Date.parse(windowEndAt) - input.samples.length / input.sampleRateHz * 1000).toISOString(),
    windowEndAt,
    timingBasis: input.recorded_at ? "device_recorded" : "server_received",
    created_at: new Date().toISOString(),
    experimental: true,
  };
  return json(await saveInference(result));
  });
}

import { MODEL_INFO } from "@/lib/model/model-runtime.mjs";
import { getLatestInference } from "@/lib/paw-store";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    status: "ready",
    runtime: "Cloudflare Workers / JavaScript CPU",
    experimental: true,
    model: MODEL_INFO,
    latestInference: await getLatestInference(),
    input: {
      samples: "100 chronological [ax,ay,az,gx,gy,gz] rows",
      sampleRateHz: 100,
      accelerationUnit: "g (gravity retained)",
      angularVelocityUnit: "degrees/second",
      metadata: "dogProfile with supported breed, ageMonths, weightKg, gender and neuteringStatus",
    },
    limitations: [
      "Behavior classification; no step-count output.",
      "Export checked against a NumPy implementation of the released weights; not validated on this collar or on new dogs.",
      "Upstream metadata mapping reconstructed from public training data; see model provenance.",
    ],
  }, { headers: { "Cache-Control": "no-store" } });
}

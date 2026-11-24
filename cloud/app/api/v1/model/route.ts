import { ACTIVITY_MODEL } from "@/lib/activity/activity-runtime.mjs";
import { getLatestInference } from "@/lib/paw-store";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    status: "ready",
    experimental: true,
    model: ACTIVITY_MODEL,
    input: { sampleRateHz: 50, samples: "200 chronological [ax,ay,az,gx,gy,gz] rows" },
    latestInference: await getLatestInference(ACTIVITY_MODEL.id),
  }, { headers: { "Cache-Control": "no-store" } });
}

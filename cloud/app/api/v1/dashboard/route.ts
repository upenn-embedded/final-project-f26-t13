import { api, json } from "../../../../lib/paw-http";
import { getLatestInference, getInferenceHistory, readDashboard } from "../../../../lib/paw-store";
import { MODEL_INFO } from "../../../../lib/model/model-runtime.mjs";
import { readStepCounter } from "../../../../lib/step-store";
import { buildActivityLog } from "../../../../lib/activity-log";
export const dynamic = "force-dynamic";
export async function GET() {
  return api(async () => {
    const [dashboard, latestInference, stepCounter, inferenceHistory] = await Promise.all([readDashboard(), getLatestInference(), readStepCounter(), getInferenceHistory()]);
    return json({ ...dashboard, model: { id: MODEL_INFO.id, status: "ready", experimental: true,
      name: MODEL_INFO.name, parameterCount: MODEL_INFO.parameterCount, sampleRateHz: 100,
      stepCountingSupported: false }, latestInference, stepCounter, activityLog: buildActivityLog(inferenceHistory) });
  });
}

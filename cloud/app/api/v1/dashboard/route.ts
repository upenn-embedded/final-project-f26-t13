import { api, json } from "../../../../lib/paw-http";
import { getLatestInference, getInferenceHistory, readDashboard } from "../../../../lib/paw-store";
import { ACTIVITY_MODEL } from "../../../../lib/activity/activity-runtime.mjs";
import { readStepCounter } from "../../../../lib/step-store";
import { buildActivityLog } from "../../../../lib/activity-log";
export const dynamic = "force-dynamic";
export async function GET() {
  return api(async () => {
    const [dashboard, latestInference, stepCounter, inferenceHistory] = await Promise.all([readDashboard(), getLatestInference(ACTIVITY_MODEL.id), readStepCounter(), getInferenceHistory(ACTIVITY_MODEL.id)]);
    return json({ ...dashboard, model: { ...ACTIVITY_MODEL, status: "ready", experimental: true }, latestInference, stepCounter, activityLog: buildActivityLog(inferenceHistory) });
  });
}

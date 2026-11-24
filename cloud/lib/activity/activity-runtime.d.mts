export const ACTIVITY_LABELS: readonly ["Resting", "Light activity", "Active", "Step-like movement"];
export type ActivityLabel = typeof ACTIVITY_LABELS[number];
export const ACTIVITY_MODEL: {
  readonly id: "paw-activity-1";
  readonly name: string;
  readonly labels: typeof ACTIVITY_LABELS;
  readonly input: { shape: [number, number]; sampleRateHz: number };
};
export interface ActivityState {
  modelId: typeof ACTIVITY_MODEL.id;
  sampleRateHz: number;
  gravity: number[] | null;
  label: ActivityLabel | null;
  candidate: ActivityLabel | null;
}
export interface ActivityResult {
  modelId: typeof ACTIVITY_MODEL.id;
  experimental: true;
  label: ActivityLabel;
  rawLabel: ActivityLabel;
  features: { dynamicG: number; gyroRmsDps: number; cadenceSpm: number | null };
}
export function createActivityState(sampleRateHz: number): ActivityState;
export function classifyActivity(samples: readonly (readonly number[])[], sampleRateHz: number, previous: ActivityState,
  step?: { addedSteps?: number; cadenceSpm?: number | null }): { state: ActivityState; result: ActivityResult };

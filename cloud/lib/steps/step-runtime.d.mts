export const STEP_ALGORITHM_VERSION: "paw-ica-1";

export const STEP_PARAMETERS: Readonly<{
  minimumSampleRateHz: number; maximumSampleRateHz: number; preferredSampleRateHz: number;
  detectorRateHz: number; gravityTimeConstantMs: number; smoothingTimeConstantMs: number;
  highThresholdG: number; lowThresholdG: number; minimumStepIntervalMs: number; settlingMs: number;
}>;

export type StepState = {
  algorithmVersion: string; sampleRateHz: number; sampleCount: number; totalSteps: number;
  phase: number; firstSampleMs: number | null; lastSampleMs: number | null;
  gravity: number; signal: number; armed: boolean;
  lastStepMs: number | null; stepIntervalMs: number | null;
};

export type StepResult = {
  algorithmVersion: string; experimental: boolean; totalSteps: number; addedSteps: number;
  sampleCount: number; durationSeconds: number; cadenceSpm: number | null;
  status: "warming_up" | "counting" | "no_periodic_gait";
  reasons: string[]; quality: { signalRmsG: number; periodicity: number; gyroRmsDps: number };
  pendingCandidates: number; stepDefinition: string;
};

export function createStepState(sampleRateHz: number): StepState;
export function processStepBatch(samples: number[][], sampleRateHz: number, state: StepState): {state: StepState; result: StepResult};

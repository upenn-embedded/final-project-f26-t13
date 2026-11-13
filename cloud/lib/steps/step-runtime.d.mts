export const STEP_ALGORITHM_VERSION: "paw-dsp-1";
export const STEP_PARAMETERS: Readonly<{
  minimumSampleRateHz: number; maximumSampleRateHz: number; preferredSampleRateHz: number;
  gravityCutoffHz: number; smoothingCutoffHz: number; minimumStepHz: number;
  maximumStepHz: number; confirmationCandidates: number; minimumPeriodicity: number;
  maximumGyroRmsDps: number; minimumExcursionG: number;
}>;
export type StepStatus = "warming_up" | "counting" | "no_periodic_gait" | "motion_rejected";
export type StepState = {
  algorithmVersion: string; sampleRateHz: number; sampleCount: number; totalSteps: number;
  gravity: number[] | null; filtered: number; previous: number; gyroEnergy: number;
  threshold: number; nextQualityTime: number; trace: number[][]; phase: number;
  peakValue: number; peakIndex: number; crossingIndex: number | null;
  candidates: number[]; confirmed: boolean; lastCandidate: number | null;
  lastRejected: number | null; lastPeriodicity: number;
};
export type StepResult = {
  algorithmVersion: string; experimental: boolean; totalSteps: number; addedSteps: number;
  sampleCount: number; durationSeconds: number; cadenceSpm: number | null;
  status: StepStatus; reasons: string[];
  quality: { signalRmsG: number; periodicity: number; gyroRmsDps: number };
  pendingCandidates: number; stepDefinition: string;
};
export function createStepState(sampleRateHz: number): StepState;
export function processStepBatch(samples: number[][], sampleRateHz: number, state: StepState): {state: StepState; result: StepResult};

import type { ActivityResult } from "./activity/activity-runtime.mjs";
import { z } from "zod";
import type { StepPeriods } from "./step-calendar.mjs";

const finite = z.number().finite();
export const stepBatchSchema = z.object({
  device_id: z.literal("paw-collar-01"),
  session_id: z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/),
  boot_id: z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/).optional(),
  seq: finite.int().min(0).max(Number.MAX_SAFE_INTEGER),
  start_time_ms: finite.min(0).max(Number.MAX_SAFE_INTEGER),
  sampleRateHz: finite.int().min(25).max(200),
  source: z.enum(["device", "replay", "simulation"]),
  samples: z.array(z.tuple([
    finite.min(-64).max(64), finite.min(-64).max(64), finite.min(-64).max(64),
    finite.min(-10000).max(10000), finite.min(-10000).max(10000), finite.min(-10000).max(10000),
  ])).min(13).max(2000),
}).strict().superRefine((value, ctx) => {
  const seconds = value.samples.length / value.sampleRateHz;
  if (seconds < 0.5 || seconds > 10) ctx.addIssue({ code: "custom", path: ["samples"], message: "Each batch must contain 0.5 to 10 seconds at its declared sampling rate." });
});
export type StepBatch = z.infer<typeof stepBatchSchema>;
export type StepSnapshot = {
  boot_id?: string | null;
  device_id: string; session_id: string; seq: number; source: StepBatch["source"];
  start_time_ms: number; end_time_ms: number; sampleRateHz: number; created_at: string;
  algorithmVersion: string; experimental: true; totalSteps: number; addedSteps: number;
  sampleCount: number; durationSeconds: number; cadenceSpm: number | null;
  status: "warming_up" | "counting" | "no_periodic_gait" | "motion_rejected";
  reasons: string[]; quality: { signalRmsG: number; periodicity: number; gyroRmsDps: number };
  activity?: ActivityResult;
  pendingCandidates: number; stepDefinition: string;
};

export type StepCounterView = {
  lifetimeSteps: number; todaySteps: number; weekSteps: number;
  bootSteps: number | null; bootId: string | null;
  periods: StepPeriods; asOf: string; timingBasis: "server_received";
  untimedSteps: number; latest: StepSnapshot | null;
  hourlyHistory: { hourAt: string; steps: number }[];
  history: { sessionId: string; seq: number; bootId: string | null;
    addedSteps: number; sessionSteps: number; receivedAt: string }[];
};

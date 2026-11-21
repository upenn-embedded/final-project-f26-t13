export const STEP_TIME_ZONE: "America/New_York";
export type StepPeriods = {
  timeZone: string;
  today: { date: string; startAt: string; endAt: string };
  week: { startDate: string; endDate: string; startAt: string; endAt: string };
};
export function stepPeriods(now?: Date): StepPeriods;
export function legacyEspBoot(sessionId: string): string | null;

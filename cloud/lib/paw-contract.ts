import { z } from "zod";

export const DEVICE_ID = "paw-collar-01";
export const SCHEMA_VERSION = 1;
const finite = z.number().finite();
const vector3 = z.tuple([finite, finite, finite]);
const alarmKinds = ["temperature_high", "heart_rate_low", "heart_rate_high"] as const;
export const commandTypes = ["start_session", "stop_session", "reset_steps", "test_buzzer", "set_thresholds"] as const;

export const settingsSchema = z.object({
  deviceName: z.string().trim().min(1).max(60),
  petName: z.string().trim().min(1).max(60),
  thresholdsEnabled: z.boolean(),
  temperatureHighC: finite.min(-20).max(80),
  heartRateLowBpm: finite.int().min(1).max(399),
  heartRateHighBpm: finite.int().min(2).max(400),
}).strict().refine((s) => s.heartRateLowBpm < s.heartRateHighBpm, {
  message: "The low heart-rate threshold must be below the high threshold.",
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings: Settings = {
  deviceName: "Collar 01",
  petName: "Your dog",
  thresholdsEnabled: false,
  temperatureHighC: 40,
  heartRateLowBpm: 60,
  heartRateHighBpm: 180,
};

export const telemetrySchema = z.object({
  schema_version: z.literal(1),
  device_id: z.literal(DEVICE_ID),
  boot_id: z.string().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/),
  seq: finite.int().min(0).max(Number.MAX_SAFE_INTEGER),
  uptime_ms: finite.int().min(0).max(Number.MAX_SAFE_INTEGER),
  recorded_at: z.string().datetime({ offset: true }).nullable(),
  source: z.enum(["device", "replay", "simulation"]),
  sensors: z.object({
    imu: z.object({
      valid: z.boolean(),
      sample_rate_hz: finite.min(0).max(3200),
      accel_g: vector3.nullable(),
      gyro_dps: vector3.nullable(),
    }).strict(),
    heart_rate: z.object({ valid: z.boolean(), bpm: finite.min(1).max(400).nullable() }).strict(),
    temperature: z.object({ valid: z.boolean(), celsius: finite.min(-40).max(125).nullable() }).strict(),
    gps: z.object({
      valid: z.boolean(),
      latitude: finite.min(-90).max(90).nullable(),
      longitude: finite.min(-180).max(180).nullable(),
    }).strict(),
  }).strict(),
  step_count: finite.int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  alarms: z.object({
    temperature_high: z.boolean(),
    heart_rate_low: z.boolean(),
    heart_rate_high: z.boolean(),
  }).strict(),
  battery_mv: finite.int().min(0).max(20000).nullable(),
  rssi_dbm: finite.min(-150).max(0).nullable(),
  command_acks: z.array(z.object({
    id: z.string().min(1).max(100),
    status: z.enum(["applied", "rejected"]),
    message: z.string().max(200).optional(),
  }).strict()).max(16).default([]),
}).strict().superRefine((value, ctx) => {
  if (value.source !== "device" && value.command_acks.length > 0) {
    ctx.addIssue({ code: "custom", path: ["command_acks"], message: "Replay and simulation records cannot acknowledge hardware commands." });
  }
  const { imu, heart_rate, temperature, gps } = value.sensors;
  if (imu.valid && (!imu.accel_g || imu.sample_rate_hz <= 0)) {
    ctx.addIssue({ code: "custom", path: ["sensors", "imu"], message: "Valid IMU data need acceleration and a positive sampling rate." });
  }
  if (!imu.valid && (imu.accel_g !== null || imu.gyro_dps !== null)) {
    ctx.addIssue({ code: "custom", path: ["sensors", "imu"], message: "Unavailable IMU readings must be null." });
  }
  if (heart_rate.valid !== (heart_rate.bpm !== null)) {
    ctx.addIssue({ code: "custom", path: ["sensors", "heart_rate"], message: "Heart-rate validity must agree with the nullable reading." });
  }
  if (temperature.valid !== (temperature.celsius !== null)) {
    ctx.addIssue({ code: "custom", path: ["sensors", "temperature"], message: "Temperature validity must agree with the nullable reading." });
  }
  if (gps.valid ? gps.latitude === null || gps.longitude === null : gps.latitude !== null || gps.longitude !== null) {
    ctx.addIssue({ code: "custom", path: ["sensors", "gps"], message: "GPS requires a valid coordinate pair or two null values." });
  }
});
export type Telemetry = z.infer<typeof telemetrySchema>;
export type StoredTelemetry = Telemetry & { id: string; received_at: string };
export type AlarmKind = typeof alarmKinds[number];
export type Alert = {
  id: string; device_id: string; record_id: string; kind: AlarmKind; message: string;
  origin: "device" | "cloud"; source: Telemetry["source"]; created_at: string; acknowledged_at: string | null;
};
export type Command = {
  id: string; device_id: string; type: typeof commandTypes[number]; payload: Record<string, unknown>;
  status: "pending" | "applied" | "rejected" | "expired";
  created_at: string; expires_at: string; acked_at: string | null; message: string | null;
};
export type Dashboard = {
  device: { id: string; name: string; petName: string; lastSeenAt: string | null; sessionState: "unknown" | "recording" | "stopped" };
  latest: StoredTelemetry | null; history: StoredTelemetry[]; alerts: Alert[]; commands: Command[];
  settings: Settings; model: null;
};

export const commandSchema = z.object({
  type: z.enum(commandTypes),
  payload: z.record(z.unknown()).default({}),
}).strict().superRefine((command, ctx) => {
  if (command.type === "set_thresholds") {
    const parsed = settingsSchema.safeParse({ ...defaultSettings, ...command.payload });
    const allowed = ["thresholdsEnabled", "temperatureHighC", "heartRateLowBpm", "heartRateHighBpm"];
    if (!parsed.success || Object.keys(command.payload).some((k) => !allowed.includes(k))) {
      ctx.addIssue({ code: "custom", path: ["payload"], message: "Invalid threshold command payload." });
    }
  } else if (Object.keys(command.payload).length > 0) {
    ctx.addIssue({ code: "custom", path: ["payload"], message: "This command does not accept a payload." });
  }
});
export type CommandInput = z.infer<typeof commandSchema>;

export function activeAlarms(record: Telemetry | null, settings: Settings): { kind: AlarmKind; origin: "device" | "cloud" }[] {
  if (!record) return [];
  return alarmKinds.flatMap<{ kind: AlarmKind; origin: "device" | "cloud" }>((kind) => {
    if (record.alarms[kind]) return [{ kind, origin: "device" as const }];
    if (!settings.thresholdsEnabled) return [];
    const temp = record.sensors.temperature;
    const hr = record.sensors.heart_rate;
    const triggered = kind === "temperature_high"
      ? temp.valid && temp.celsius !== null && temp.celsius > settings.temperatureHighC
      : hr.valid && hr.bpm !== null && (kind === "heart_rate_low" ? hr.bpm < settings.heartRateLowBpm : hr.bpm > settings.heartRateHighBpm);
    return triggered ? [{ kind, origin: "cloud" as const }] : [];
  });
}

export function isNewCurrentRecord(current: Telemetry | null, incoming: Telemetry, knownBoot: boolean): boolean {
  if (!current) return true;
  if (current.source === "device" && incoming.source !== "device") return false;
  if (current.source !== "device" && incoming.source === "device") return true;
  if (incoming.boot_id === current.boot_id) return incoming.seq > current.seq;
  return !knownBoot;
}

export function recordIdentity(record: Telemetry): string {
  return `${record.device_id}/${record.boot_id}/${record.seq}`;
}

export function sameRecord(a: Telemetry, b: Telemetry): boolean {
  return JSON.stringify(telemetrySchema.parse(a)) === JSON.stringify(telemetrySchema.parse(b));
}

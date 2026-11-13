CREATE TABLE `paw_alarm_state` (
	`device_id` text PRIMARY KEY NOT NULL,
	`body_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `paw_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`record_id` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`origin` text NOT NULL,
	`source` text NOT NULL,
	`created_at` text NOT NULL,
	`acknowledged_at` text
);
--> statement-breakpoint
CREATE INDEX `paw_alert_created_index` ON `paw_alerts` (`device_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `paw_boots` (
	`device_id` text NOT NULL,
	`boot_id` text NOT NULL,
	`first_seen_at` text NOT NULL,
	`last_seq` integer NOT NULL,
	PRIMARY KEY(`device_id`, `boot_id`)
);
--> statement-breakpoint
CREATE TABLE `paw_commands` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`type` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`acked_at` text,
	`message` text
);
--> statement-breakpoint
CREATE INDEX `paw_command_created_index` ON `paw_commands` (`device_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `paw_inference` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`created_at` text NOT NULL,
	`source` text NOT NULL,
	`body_json` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `paw_inference_created_index` ON `paw_inference` (`device_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `paw_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`body_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `paw_telemetry` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text NOT NULL,
	`boot_id` text NOT NULL,
	`seq` integer NOT NULL,
	`uptime_ms` integer NOT NULL,
	`recorded_at` text,
	`received_at` text NOT NULL,
	`source` text NOT NULL,
	`body_json` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `paw_record_identity` ON `paw_telemetry` (`device_id`,`boot_id`,`seq`);--> statement-breakpoint
CREATE INDEX `paw_received_index` ON `paw_telemetry` (`device_id`,`received_at`);
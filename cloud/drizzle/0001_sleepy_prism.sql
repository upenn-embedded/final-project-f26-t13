CREATE TABLE `paw_step_batches` (
	`device_id` text NOT NULL,
	`session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`payload_hash` text NOT NULL,
	`result_json` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`device_id`, `session_id`, `seq`)
);
--> statement-breakpoint
CREATE TABLE `paw_step_sessions` (
	`device_id` text NOT NULL,
	`session_id` text NOT NULL,
	`source` text NOT NULL,
	`sample_rate_hz` integer NOT NULL,
	`last_seq` integer NOT NULL,
	`next_time_ms` integer NOT NULL,
	`state_json` text NOT NULL,
	`result_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`device_id`, `session_id`)
);

CREATE TABLE `paw_step_ledger` (
	`device_id` text NOT NULL,
	`session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`source` text NOT NULL,
	`boot_id` text,
	`added_steps` integer NOT NULL,
	`session_steps` integer NOT NULL,
	`received_at` text NOT NULL,
	PRIMARY KEY(`device_id`, `session_id`, `seq`)
);
--> statement-breakpoint
CREATE INDEX `paw_step_ledger_time_index` ON `paw_step_ledger` (`device_id`,`source`,`received_at`);--> statement-breakpoint
CREATE TABLE `paw_step_ledger_imports` (
	`device_id` text PRIMARY KEY NOT NULL,
	`imported_at` text NOT NULL
);

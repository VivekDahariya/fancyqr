CREATE TABLE `upload_intents` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`bytes` integer NOT NULL,
	`staging_key` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `upload_intents_staging_key_unique` ON `upload_intents` (`staging_key`);--> statement-breakpoint
CREATE INDEX `upload_intents_owner_idx` ON `upload_intents` (`owner_id`);

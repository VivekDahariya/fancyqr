CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `surprises` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`title` text NOT NULL,
	`text_body` text,
	`media_kind` text DEFAULT 'none' NOT NULL,
	`media_key` text,
	`media_mime` text,
	`media_bytes` integer,
	`share_token` text NOT NULL,
	`max_scans` integer NOT NULL,
	`max_viewers` integer NOT NULL,
	`allow_download` integer DEFAULT false NOT NULL,
	`scans_used` integer DEFAULT 0 NOT NULL,
	`revoked` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `surprises_share_token_unique` ON `surprises` (`share_token`);--> statement-breakpoint
CREATE INDEX `surprises_owner_idx` ON `surprises` (`owner_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `viewers` (
	`surprise_id` text NOT NULL,
	`viewer_hash` text NOT NULL,
	`scans` integer DEFAULT 0 NOT NULL,
	`first_seen` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`surprise_id`, `viewer_hash`),
	FOREIGN KEY (`surprise_id`) REFERENCES `surprises`(`id`) ON UPDATE no action ON DELETE cascade
);

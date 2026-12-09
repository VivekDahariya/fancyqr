ALTER TABLE `surprises` ADD `drawing` text;--> statement-breakpoint
ALTER TABLE `surprises` ADD `drawing_digest` text;--> statement-breakpoint
CREATE UNIQUE INDEX `surprises_drawing_digest_uq` ON `surprises` (`drawing_digest`);
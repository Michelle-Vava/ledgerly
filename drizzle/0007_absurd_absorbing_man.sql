CREATE TABLE `journal_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`operation_id` integer NOT NULL,
	`source_id` text NOT NULL,
	`kind` text NOT NULL,
	`reverses` integer,
	`occurred_on` text NOT NULL,
	`snapshot` text NOT NULL,
	FOREIGN KEY (`operation_id`) REFERENCES `journal_operations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `journal_entries_source_idx` ON `journal_entries` (`source_id`);--> statement-breakpoint
CREATE INDEX `journal_entries_operation_idx` ON `journal_entries` (`operation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_reverses_idx` ON `journal_entries` (`reverses`);--> statement-breakpoint
CREATE TABLE `journal_operations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text NOT NULL,
	`actor_id` text,
	`actor_name` text,
	`label` text NOT NULL,
	`undo_of` integer
);
--> statement-breakpoint
CREATE TABLE `postings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entry_id` integer NOT NULL,
	`ledger_account` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `postings_entry_idx` ON `postings` (`entry_id`);--> statement-breakpoint
CREATE INDEX `postings_ledger_idx` ON `postings` (`ledger_account`);
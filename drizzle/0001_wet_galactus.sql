CREATE TABLE `category_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`field` text NOT NULL,
	`operator` text NOT NULL,
	`pattern` text NOT NULL,
	`case_sensitive` integer DEFAULT false NOT NULL,
	`direction` text DEFAULT 'any' NOT NULL,
	`account_id` text,
	`category_id` text NOT NULL,
	`priority` integer NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `category_rules_priority_idx` ON `category_rules` (`priority`);
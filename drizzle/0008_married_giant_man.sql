CREATE TABLE `scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`horizon_months` integer NOT NULL,
	`changes` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);

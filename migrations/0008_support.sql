CREATE TABLE `contact_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_slug` text NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`order_number` text,
	`message` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `contact_messages_brand_idx` ON `contact_messages` (`brand_slug`);--> statement-breakpoint
CREATE TABLE `issue_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`photo_file` text,
	`status` text DEFAULT 'open' NOT NULL,
	`outcome` text,
	`task_id` text,
	`created_at` text NOT NULL,
	`resolved_at` text
);
--> statement-breakpoint
CREATE INDEX `issue_reports_order_idx` ON `issue_reports` (`order_id`);
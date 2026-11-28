CREATE TABLE `vendor_order_data` (
	`adapter` text NOT NULL,
	`order_key` text NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`adapter`, `order_key`)
);
--> statement-breakpoint
CREATE TABLE `vendor_tokens` (
	`adapter` text PRIMARY KEY NOT NULL,
	`access_token` text NOT NULL,
	`access_expires_at` text NOT NULL,
	`refresh_token` text NOT NULL,
	`refresh_expires_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `fulfillments` ADD `vendor_status` text;--> statement-breakpoint
ALTER TABLE `vendors` ADD `auto_pay` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `vendors` ADD `auto_pay_limit_cents` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `vendors` ADD `auto_pay_limit_currency` text DEFAULT 'USD' NOT NULL;
CREATE TABLE `fulfillments` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`order_item_id` text NOT NULL,
	`vendor_offer_id` text NOT NULL,
	`status` text DEFAULT 'placed' NOT NULL,
	`vendor_order_ref` text NOT NULL,
	`cost_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`tracking_number` text,
	`carrier` text,
	`note` text,
	`placed_at` text NOT NULL,
	`shipped_at` text,
	`delivered_at` text
);
--> statement-breakpoint
CREATE INDEX `fulfillments_order_idx` ON `fulfillments` (`order_id`);--> statement-breakpoint
CREATE TABLE `operator_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`detail` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text
);
--> statement-breakpoint
CREATE INDEX `operator_tasks_order_idx` ON `operator_tasks` (`order_id`);--> statement-breakpoint
CREATE TABLE `order_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`order_id` text NOT NULL,
	`key` text NOT NULL,
	`type` text NOT NULL,
	`from_status` text,
	`to_status` text,
	`actor_kind` text NOT NULL,
	`actor_id` text,
	`detail` text DEFAULT '{}' NOT NULL,
	`occurred_at` text NOT NULL,
	`recorded_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_events_order_key_idx` ON `order_events` (`order_id`,`key`);--> statement-breakpoint
CREATE INDEX `order_events_order_idx` ON `order_events` (`order_id`);--> statement-breakpoint
CREATE TABLE `vendor_offers` (
	`id` text PRIMARY KEY NOT NULL,
	`vendor_id` text NOT NULL,
	`variant_id` text NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`adapter` text NOT NULL,
	`adapter_config` text DEFAULT '{}' NOT NULL,
	`vendor_sku` text DEFAULT '' NOT NULL,
	`cost_cents` integer NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX `vendor_offers_variant_idx` ON `vendor_offers` (`variant_id`);--> statement-breakpoint
CREATE INDEX `vendor_offers_vendor_idx` ON `vendor_offers` (`vendor_id`);--> statement-breakpoint
CREATE TABLE `vendors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `orders` ADD `payment_intent_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `promised_ship_by` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `ship_by_at` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `action_token_hash` text;--> statement-breakpoint
CREATE TRIGGER `order_events_no_update` BEFORE UPDATE ON `order_events` BEGIN SELECT RAISE(ABORT, 'order_events is append-only'); END;--> statement-breakpoint
CREATE TRIGGER `order_events_no_delete` BEFORE DELETE ON `order_events` BEGIN SELECT RAISE(ABORT, 'order_events is append-only'); END;

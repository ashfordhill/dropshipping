CREATE TABLE `candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`platform` text NOT NULL,
	`source_url` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'idea' NOT NULL,
	`trend_notes` text DEFAULT '' NOT NULL,
	`samples` text DEFAULT '[]' NOT NULL,
	`rubric` text DEFAULT '{}' NOT NULL,
	`rubric_notes` text DEFAULT '' NOT NULL,
	`checklist` text DEFAULT '{}' NOT NULL,
	`photos` text DEFAULT '[]' NOT NULL,
	`supplier_cost_cents` integer DEFAULT 0 NOT NULL,
	`agent_fee_cents` integer DEFAULT 0 NOT NULL,
	`shipping_cents` integer DEFAULT 0 NOT NULL,
	`duty_cents` integer DEFAULT 0 NOT NULL,
	`packaging_cents` integer DEFAULT 0 NOT NULL,
	`target_price_cents` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`listing_title` text DEFAULT '' NOT NULL,
	`listing_description` text DEFAULT '' NOT NULL,
	`product_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `candidates_status_idx` ON `candidates` (`status`);
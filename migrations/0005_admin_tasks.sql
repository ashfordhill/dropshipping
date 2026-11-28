ALTER TABLE `fulfillments` ADD `payment_method` text;--> statement-breakpoint
ALTER TABLE `operator_tasks` ADD `resolution` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `operator_tasks` ADD `resolved_by` text;
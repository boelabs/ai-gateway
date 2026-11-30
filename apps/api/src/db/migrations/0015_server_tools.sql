CREATE TABLE "tool_providers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"provider_key" text NOT NULL,
	"secret" jsonb NOT NULL,
	"hint" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"cents_per_call" double precision,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tool_providers_provider_key_format" CHECK ("tool_providers"."provider_key" ~ '^[a-z0-9]+$'),
	CONSTRAINT "tool_providers_cents_per_call_valid" CHECK ("tool_providers"."cents_per_call" is null or "tool_providers"."cents_per_call" >= 0)
);
--> statement-breakpoint
ALTER TABLE "router_settings" ADD COLUMN "server_tools" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tool_providers_name_idx" ON "tool_providers" USING btree (lower("name"));
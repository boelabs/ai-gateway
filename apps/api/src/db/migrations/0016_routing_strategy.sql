ALTER TABLE "router_settings" ALTER COLUMN "routing_strategy" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "router_settings" ALTER COLUMN "routing_strategy" SET DEFAULT 'balanced'::text;--> statement-breakpoint
UPDATE "router_settings" SET "routing_strategy" = CASE "routing_strategy"
	WHEN 'simple-shuffle' THEN 'balanced'
	WHEN 'health-aware' THEN 'balanced'
	WHEN 'usage-based-tpm' THEN 'least-busy'
	WHEN 'usage-based-rpm' THEN 'least-busy'
	WHEN 'latency-based' THEN 'fastest'
	WHEN 'throughput-based' THEN 'fastest'
	WHEN 'price-based' THEN 'cheapest'
	ELSE "routing_strategy"
END;--> statement-breakpoint
DROP TYPE "public"."routing_strategy";--> statement-breakpoint
CREATE TYPE "public"."routing_strategy" AS ENUM('balanced', 'sticky', 'least-busy', 'fastest', 'cheapest');--> statement-breakpoint
ALTER TABLE "router_settings" ALTER COLUMN "routing_strategy" SET DEFAULT 'balanced'::"public"."routing_strategy";--> statement-breakpoint
ALTER TABLE "router_settings" ALTER COLUMN "routing_strategy" SET DATA TYPE "public"."routing_strategy" USING "routing_strategy"::"public"."routing_strategy";
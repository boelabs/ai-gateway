/** How the router picks one deployment from a pool. */
export const ROUTING_STRATEGIES = [
	"balanced",
	"sticky",
	"least-busy",
	"fastest",
	"cheapest",
] as const;

export type RoutingStrategy = (typeof ROUTING_STRATEGIES)[number];

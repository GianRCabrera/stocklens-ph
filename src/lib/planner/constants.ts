/** FMETF tracks the PSEi and is something you can actually buy, unlike the
 * index itself — the honest "just buy the market" comparison. */
export const PLANNER_BENCHMARK_TICKER = "FMETF.PS";

export const PLANNER_DEFAULT_TICKER = "BDO.PS";
export const PLANNER_DEFAULT_MONTHLY_PHP = 5_000;
export const PLANNER_MIN_MONTHLY_PHP = 1_000;
export const PLANNER_MAX_MONTHLY_PHP = 10_000_000;
/** How far back price history goes (BAR_RANGE_DAYS["5y"]). */
export const PLANNER_MAX_YEARS = 5;

/** A mix needs at least two stocks; five keeps the form and the fee
 * comparison readable. */
export const PLANNER_MIX_MIN = 2;
export const PLANNER_MIX_MAX = 5;
export const PLANNER_DEFAULT_MIX = [
  { ticker: "FMETF.PS", weight: 50 },
  { ticker: "BDO.PS", weight: 25 },
  { ticker: "AREIT.PS", weight: 25 },
];

/** Goal planner bounds. */
export const PLANNER_GOAL_MIN_TARGET_PHP = 10_000;
export const PLANNER_GOAL_MAX_PHP = 1_000_000_000;
export const PLANNER_GOAL_MAX_YEARS = 40;
export const PLANNER_GOAL_DEFAULT = { targetPhp: 1_000_000, years: 10, initialPhp: 0 };

import type { SignalAction } from "@/lib/signal/types";

export type JournalEntryStatus = "pending" | "resolved";

export type JournalEntry = {
  id: string;
  ticker: string;
  companyName: string;
  /** YYYY-MM-DD, the date the call was logged. */
  loggedAt: string;
  action: SignalAction;
  confidence: number;
  horizonDays: number;
  entryPrice: number;
  stopLoss: number | null;
  target: number | null;
  rationale: string;
  status: JournalEntryStatus;
  resolvedAt: string | null;
  actualPrice: number | null;
  actualReturnPct: number | null;
  /** First trading date on or after loggedAt (day 0 of the horizon). */
  entryDate: string | null;
  /** PSEi return from entryDate to resolvedAt — what holding the index did
   * over the same window. */
  benchmarkReturnPct: number | null;
  /** Estimated round-trip cost % (fees + one tick of spread) for a call
   * you'd actually trade — "models lean up" only; null otherwise. */
  costPct: number | null;
};

export type NewJournalEntryInput = {
  ticker: string;
  companyName: string;
  action: SignalAction;
  confidence: number;
  horizonDays: number;
  entryPrice: number;
  stopLoss: number | null;
  target: number | null;
  rationale: string;
};

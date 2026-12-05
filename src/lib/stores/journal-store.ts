"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { tickerToPath } from "@/lib/forecast";
import { scoreJournalEntry, type PricePoint } from "@/lib/journal/resolve";
import type { JournalEntry, NewJournalEntryInput } from "@/lib/journal/types";
import { estimateRoundTripCostPct } from "@/lib/signal/realistic-backtest";

type JournalState = {
  entries: JournalEntry[];
  addEntry: (input: NewJournalEntryInput) => void;
  removeEntry: (id: string) => void;
  /** Splices back a previously-removed entry unchanged (id, resolution
   * status, etc. all preserved) — used by the journal table's Undo action,
   * which must restore exactly what was removed, not re-log a fresh call. */
  restoreEntry: (entry: JournalEntry) => void;
  resolveEntries: () => Promise<void>;
};

/** Today's date in Manila (YYYY-MM-DD). The PSE trades on Manila time; a
 * UTC date would stamp calls logged before 8am Manila as the previous day. */
export function manilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** v1 entries predate benchmark/cost scoring; give them the new fields as
 * null so resolveEntries backfills them. */
export function migrateJournalState(persisted: unknown, version: number): unknown {
  if (version >= 2 || !persisted || typeof persisted !== "object") return persisted;
  const state = persisted as { entries?: Partial<JournalEntry>[] };
  return {
    ...state,
    entries: (state.entries ?? []).map((e) => ({
      entryDate: null,
      benchmarkReturnPct: null,
      costPct: null,
      ...e,
    })),
  };
}

async function fetchCloses(ticker: string): Promise<PricePoint[] | undefined> {
  try {
    const res = await fetch(`/api/stocks/${tickerToPath(ticker)}/indicators?range=1y`);
    if (!res.ok) return undefined;
    const body = (await res.json()) as { points?: PricePoint[] };
    return body.points;
  } catch {
    return undefined;
  }
}

function needsScoring(e: JournalEntry): boolean {
  return e.status === "pending" || e.benchmarkReturnPct == null;
}

export const useJournalStore = create<JournalState>()(
  persist(
    (set, get) => ({
      entries: [],
      addEntry: (input) => {
        const entry: JournalEntry = {
          ...input,
          id: crypto.randomUUID(),
          loggedAt: manilaToday(),
          status: "pending",
          resolvedAt: null,
          actualPrice: null,
          actualReturnPct: null,
          entryDate: null,
          benchmarkReturnPct: null,
          costPct: null,
        };
        set((state) => ({ entries: [entry, ...state.entries] }));
      },
      removeEntry: (id) => {
        set((state) => ({ entries: state.entries.filter((e) => e.id !== id) }));
      },
      restoreEntry: (entry) => {
        set((state) => ({ entries: [entry, ...state.entries] }));
      },
      resolveEntries: async () => {
        const todo = get().entries.filter(needsScoring);
        if (todo.length === 0) return;

        const tickers = [...new Set(todo.map((e) => e.ticker))];
        // The PSEi rides along as the benchmark for every call.
        const [indexPoints, ...tickerPoints] = await Promise.all([
          fetchCloses("PSEI.PS"),
          ...tickers.map((t) => fetchCloses(t)),
        ]);
        const pointsByTicker = new Map(tickers.map((t, i) => [t, tickerPoints[i]]));

        set((state) => ({
          entries: state.entries.map((entry) =>
            needsScoring(entry)
              ? scoreJournalEntry(
                  entry,
                  pointsByTicker.get(entry.ticker),
                  indexPoints,
                  (price) => estimateRoundTripCostPct(price),
                )
              : entry,
          ),
        }));
      },
    }),
    {
      name: "stocklens-journal",
      version: 2,
      migrate: migrateJournalState,
    },
  ),
);

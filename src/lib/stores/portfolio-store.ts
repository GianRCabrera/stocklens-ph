"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { checkTransactions, type Transaction } from "@/lib/portfolio/compute";
import {
  PORTFOLIO_MAX_TRANSACTIONS,
  type TransactionInput,
} from "@/lib/portfolio/validate";

export type StoreResult = { ok: true } | { ok: false; error: string };

type PortfolioState = {
  transactions: Transaction[];
  /** Refuses a sell that isn't covered by earlier buys. */
  addTransaction: (t: TransactionInput) => StoreResult;
  /** Adds several at once (broker CSV import); all or nothing. */
  addTransactions: (ts: TransactionInput[]) => StoreResult;
  /** Refuses removing a buy that a later sell depends on. */
  removeTransaction: (id: string) => StoreResult;
  /** Replaces everything — used by import, after the caller confirms. */
  replaceAll: (ts: TransactionInput[]) => void;
};

const withId = (t: TransactionInput): Transaction => ({ ...t, id: crypto.randomUUID() });

/** v1 stored only buys, as `buys`. */
export function migratePortfolioState(persisted: unknown, version: number): unknown {
  if (version >= 2 || !persisted || typeof persisted !== "object") return persisted;
  const state = persisted as { buys?: Omit<Transaction, "side">[] };
  return {
    transactions: (state.buys ?? []).map((b) => ({ ...b, side: "buy" as const })),
  };
}

/** Holdings live in this browser only, like the watchlist and journal;
 * the Export/Import backup moves them between browsers. */
export const usePortfolioStore = create<PortfolioState>()(
  persist(
    (set, get) => ({
      transactions: [],
      addTransaction: (t) => get().addTransactions([t]),
      addTransactions: (ts) => {
        const current = get().transactions;
        if (current.length + ts.length > PORTFOLIO_MAX_TRANSACTIONS) {
          return { ok: false, error: `A portfolio can hold up to ${PORTFOLIO_MAX_TRANSACTIONS} trades.` };
        }
        const next = [...current, ...ts.map(withId)];
        const problem = checkTransactions(next);
        if (problem) return { ok: false, error: problem };
        set({ transactions: next });
        return { ok: true };
      },
      removeTransaction: (id) => {
        const next = get().transactions.filter((t) => t.id !== id);
        const problem = checkTransactions(next);
        if (problem) {
          return { ok: false, error: `Remove the later sell first. ${problem}` };
        }
        set({ transactions: next });
        return { ok: true };
      },
      replaceAll: (ts) => set({ transactions: ts.map(withId) }),
    }),
    { name: "stocklens-portfolio", version: 2, migrate: migratePortfolioState },
  ),
);

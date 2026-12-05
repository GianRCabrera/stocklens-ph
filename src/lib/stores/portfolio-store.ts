"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { SUPPORTED_TICKERS } from "@/lib/constants/tickers";
import type { Buy } from "@/lib/portfolio/compute";

export const PORTFOLIO_MAX_BUYS = 500;

export type BuyInput = Omit<Buy, "id">;

export type BuyValidation =
  | { ok: true; buy: BuyInput }
  | { ok: false; error: string };

/** Checks a buy before it's stored: a listed ticker, a real date no later
 * than today, whole shares and a positive price. */
export function validateBuy(
  input: { ticker: string; date: string; shares: string; price: string },
  today: string,
): BuyValidation {
  const ticker = input.ticker.toUpperCase();
  if (!SUPPORTED_TICKERS.some((t) => t.ticker === ticker)) {
    return { ok: false, error: "Pick a stock from the list." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date))) {
    return { ok: false, error: "Enter the date you bought." };
  }
  if (input.date > today) return { ok: false, error: "The date can't be in the future." };
  if (input.date < "2000-01-01") return { ok: false, error: "That date is too far back." };
  const shares = Number(input.shares);
  if (!Number.isInteger(shares) || shares <= 0) {
    return { ok: false, error: "Shares must be a whole number above zero." };
  }
  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: "Enter the price you paid per share." };
  }
  return { ok: true, buy: { ticker, date: input.date, shares, price } };
}

type PortfolioState = {
  buys: Buy[];
  addBuy: (buy: BuyInput) => boolean;
  removeBuy: (id: string) => void;
};

/** Holdings live in this browser only, like the watchlist and journal. */
export const usePortfolioStore = create<PortfolioState>()(
  persist(
    (set, get) => ({
      buys: [],
      addBuy: (buy) => {
        if (get().buys.length >= PORTFOLIO_MAX_BUYS) return false;
        set((state) => ({ buys: [...state.buys, { ...buy, id: crypto.randomUUID() }] }));
        return true;
      },
      removeBuy: (id) => set((state) => ({ buys: state.buys.filter((b) => b.id !== id) })),
    }),
    { name: "stocklens-portfolio", version: 1 },
  ),
);

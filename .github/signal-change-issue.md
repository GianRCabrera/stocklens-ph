---
title: "Signal change detected"
labels: signal-change
---

The 7-day model consensus changed for one or more tracked tickers:

{{ env.SUMMARY }}

This is not a trade signal: after costs, these 7-day leans haven't beaten
holding the PSEi (see `data/signal-reality.json`). Worth a look, not an action.

Ticker list: `data/notify-watchlist.json`. Edit it to match your real
watchlist — this runs independently of the in-app watchlist (localStorage,
not readable from a scheduled job).

Only the latest signal-change issue stays open: when the next change is
filed, this one is closed automatically with a link to it.

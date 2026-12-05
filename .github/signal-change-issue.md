---
title: "Signal change detected"
labels: signal-change
---

The consensus Buy/Hold/Avoid signal changed for one or more tracked tickers:

{{ env.SUMMARY }}

Ticker list: `data/notify-watchlist.json`. Edit it to match your real
watchlist — this runs independently of the in-app watchlist (localStorage,
not readable from a scheduled job).

Only the latest signal-change issue stays open: when the next change is
filed, this one is closed automatically with a link to it.

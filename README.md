# Launch Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/trimokunn-collab/token-launch-radar-v4/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/trimokunn-collab/token-launch-radar-v4/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Pre-token protocols, valued from their own record. Launch Radar ranks the
198 pre-token protocols in the sealed DefiLlama snapshot (2026-11-14) by
implied value = TVL × fitted multiple × token odds, and prices an 8-step
farm plan for each one.

## How it works

- **Value if a token launches** — a ridge regression of log market cap on
  log TVL (quadratic), category effects, and ridge-shrunk 7-day growth,
  fitted on the snapshot's 95 traded tokens.
- **Token odds** — a ridge logistic model over 442 peer protocols (244
  record a token): years listed, family, size, growth, and category.
- **Honest errors** — every penalty is re-tuned inside each test fold
  (nested leave-one-out and walk-forward), so the printed errors carry no
  tuning bias. A term is kept only if it improves both held-out tests;
  rejected terms and a must-not-help control are printed on the page.
- **Honest ranges** — P10–P90 bands are conformal order statistics of
  walk-forward residuals; measured coverage is printed next to the stated
  rate (85% walk-forward, 78% on the stricter expanding check).
- **Farm economics** — each plan nets the expected drop plus the yield on
  parked capital against fees and the ticket's T-bill cost, per hour.
  Bootstrap rank ranges (80 refits) show how much of the order is noise.

The dashboard recomputes the whole board in the browser from `data.js` and
checks it against `board.json` (ranks, totals, checksum) on the page.

## Run

```sh
node main.ts --input <snapshot.json> --output <output-dir>
```

Writes `board.json`, `dashboard/` (index.html, style.css, app.js, data.js),
`screenshots/`, and `dossier.json` (via the vendored `buildDossier`).
Deterministic: two runs produce byte-identical output. Runtime ~50 s.

## License

MIT — see `LICENSE`.

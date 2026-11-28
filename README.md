[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Lethang03/token-radar-makefun/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Lethang03/token-radar-makefun/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — pre-token protocols ranked by implied value

**Token Radar** reads a frozen DefiLlama snapshot (758 protocols, as of 2026-11-14) and answers one question: *which protocol that records no token yet is worth farming next, and what do I do about it?*

It ranks 225 pre-token protocols — all 40 on the watchlist (TVL ≥ $50M, no token recorded, not a wrapped/staked/bridged product) plus 185 early ones the watchlist leaves out, chosen by TVL — by an **implied launch value** derived from the snapshot itself, and gives every row a concrete six-step farm plan with costs and times.

## The value model (see METHODOLOGY.md)

```
implied = TVL × category ratio × growth × maturity
```

- **Category ratio**: the median FDV/TVL (market cap / TVL) of the tokened protocols in the same category, shrunk toward the global median (prior weight 4) and clamped to [0.02, 1.20]. Thin categories can't inherit one outlier's multiple.
- **Growth**: `1 + 0.40 × clamp(7-day TVL change, −50%, +100%) / 100`.
- **Maturity**: `0.75 + 0.25 × min(age since listing, 1095 days) / 1095` (unknown age = 365 days).
- Tokened protocols never enter the ranked board — they are the comparables, shown separately in the dashboard under "Already launched".

No protocol name is special-cased; every row runs the same functions in `main.ts`. "Records no token" describes the DefiLlama record, not the world — nothing here promises an airdrop or a launch date, and implied values are this entry's own model claim, never a market price.

## The dashboard

`dashboard/` is a static page (no network, no CDN, system fonts only):

- **Board** — ranked table with search, category / chain / status filters, and sorting by implied value, TVL, 7-day growth or name.
- **Detail view** — click any row: TVL, 7-day change, age, the full model arithmetic with a live recomputation, comparables in its category, and the six-step farm plan.
- **Already launched — comparables** — every category ratio with its comparable count and median, plus the largest tokened protocols by market cap.
- **Methodology** — the formula, the constants, and a worked example for the #1 row.

## Run it

Requires Node.js 22.18+ and nothing else (standard library only, no network, deterministic — two runs write identical bytes).

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# or, with the kit beside this repo:
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

That writes `out/board.json` (225 rows), `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`. Open `out/dashboard/index.html` in a browser (it reads `../data.js`).

## Files

- `main.ts` — the entrypoint: snapshot parsing, comparables model, board build, farm plans, output + dossier.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied verbatim from the kit.
- `dashboard/index.html`, `app.css`, `app.js` — the static dashboard.
- `screenshots/` — 1-board, 2-detail, 3-filtered, captured from the real dashboard in headless Chrome.
- `METHODOLOGY.md` — the full model, category ratios and a worked example.

## Links

- Bounty: <https://make.fun/bounty/token-radar-01>
- make.fun: <https://make.fun/?ref=15dh68ty>

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Lethang03.

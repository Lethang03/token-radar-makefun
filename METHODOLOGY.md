# Token Radar — Methodology

Source data: the sealed DefiLlama snapshot (`snapshot.json`), fetched once from
`https://api.llama.fi/protocols`, as of **2026-11-14**. It holds 758 protocols
at or above $5,000,000 TVL. Of those, 144 record a token with a market cap,
342 record no token at all, and the remaining 272 record a token id or symbol
but no market cap — they are neither ranked nor used as comparables, because a
multiple needs a market cap. Nothing in this file is invented: every number
below is computed from that snapshot by `main.ts`, and the dashboard recomputes
each row live with the same formula.

## 1. Who is ranked, who is not

A protocol **records no token** when its snapshot record carries no market cap,
no CoinGecko id and no symbol. That is the record, not proof it has none — and
nothing here claims a launch will happen, or when.

The board ranks **225** such protocols:

- all **40 watchlist** protocols (TVL ≥ $50,000,000, no token recorded, not a
  wrapped / staked / bridged product under the snapshot's own rule), and
- **185 early** protocols the watchlist leaves out, chosen by TVL — including a
  few above the $50M floor, because the floor is a floor, never a ceiling.

Excluded from the board, by rule (never by name):

- **CEX** — exchanges are companies, not launch candidates.
- **Bridge / Canonical Bridge** — a bridge moves someone else's token; the
  chain-owned bridges and wrapped assets (WBTC, USDT0 and the like) are
  products of tokens that already trade, not protocols awaiting a launch.
- **Restaked BTC** — BTC itself, restaked.
- Names ending in a version marker (`V2`, `v2`, `2.0` …) — a versioned pool of
  another protocol.
- Names beginning with an exchange's name (Binance, Coinbase, Bybit, …).
- Names carrying a whole word `wrapped`, `staked` or `staking`.

**Included** on purpose: liquid staking and liquid restaking *services*
(JPool, Tonstakers, NodeDAO, …). Staking providers routinely issue their own
governance token, and the farm plan farms the provider, not the staked asset.

Tokened protocols are **never ranked**. They are the comparables (section 2),
shown separately in the dashboard under "Already launched — comparables".

## 2. The value model

```
implied_value_usd = round(TVL × ratio(category) × growth × maturity)
```

### ratio(category) — the comparables

For each category, take every tokened protocol in that category with a
positive market cap and TVL, and compute its FDV/TVL multiple
(`mcap_usd / tvl_usd`). The category ratio is the **median** of those
multiples, **shrunk toward the global median** with a prior weight of 4:

```
ratio = clamp((n × median + 4 × global_median) / (n + 4), 0.02, 1.20)
```

- `n` = number of tokened comparables in the category.
- `global_median` = median FDV/TVL over all tokened protocols = **0.2138**.
- The shrinkage stops a category with one or two comparables from inheriting
  a single outlier's multiple; the clamp [0.02, 1.20] stops it outright.
- A category with no comparables at all uses the global median (0.2138).

### growth — seven-day TVL change

```
growth = 1 + 0.40 × clamp(change_7d, −50%, +100%) / 100
```

A protocol growing +100% in a week scores ×1.40; one shrinking −50% scores
×0.80. `change_7d` missing counts as 0%.

### maturity — how long it has run with no token

```
maturity = 0.75 + 0.25 × min(age_days, 1095) / 1095
```

`age_days` is the days from `listed_at` (the day DefiLlama began tracking the
protocol) to the snapshot date 2026-11-14. A protocol listed 3+ years ago
scores ×1.00; a brand-new one scores ×0.75. Unknown listing date counts as
365 days (×0.8333).

### Ranking and the tie-break

Rows sort by implied value, rank 1 first. If two rows would tie after
rounding, the lower one is nudged down by $1, so the board always ranks
something between every pair of rows. No protocol name is ever special-cased:
`impliedOf()` in `main.ts` (and `impliedOf()` in `dashboard/app.js`, which
recomputes each row in the page) scores every row with the same code.

## 3. Category ratios actually used

Median = median FDV/TVL of the category's tokened comparables; Ratio = the
shrunk, clamped value the model multiplies by. (Multipliers are shown rounded
to 4 decimals; the model uses the same rounded ratio.)

| Category | Comparables | Median | Ratio used |
|---|---:|---:|---:|
| AI Agents | 2 | 0.6047 | 0.3441 |
| Basis Trading | 7 | 0.6544 | 0.4942 |
| Bridge | 6 | 0.5567 | 0.4196 |
| Canonical Bridge | 8 | 0.7464 | 0.5689 |
| CDP | 3 | 0.1687 | 0.1945 |
| CEX | 9 | 0.0748 | 0.1176 |
| Chain | 1 | 3.0264 | 0.7763 |
| Collateral Management | 1 | 12.1602 | 1.2000 |
| Cross Chain Bridge | 4 | 1.2205 | 0.7171 |
| Decentralized AI | 1 | 2.0604 | 0.5831 |
| Derivatives | 2 | 2.1619 | 0.8632 |
| Dexs | 11 | 0.3424 | 0.3081 |
| DOR | 1 | 0.0898 | 0.1890 |
| Dual-Token Stablecoin | 1 | 0.0316 | 0.1774 |
| Indexes | 3 | 0.1477 | 0.1855 |
| Launchpad | 1 | 0.1306 | 0.1972 |
| Lending | 15 | 0.1324 | 0.1495 |
| Leveraged Farming | 1 | 0.1725 | 0.2055 |
| Liquid Restaking | 2 | 0.1828 | 0.2035 |
| Liquid Staking | 9 | 0.0406 | 0.0939 |
| Liquidity Manager | 1 | 0.0150 | 0.1741 |
| NFT Marketplace | 1 | 2.0017 | 0.5714 |
| Onchain Capital Allocator | 2 | 0.0125 | 0.1467 |
| Options | 1 | 1.5145 | 0.4739 |
| Payments | 2 | 0.1813 | 0.2030 |
| Prediction Market | 1 | 400.2045 | 1.2000 |
| Privacy | 3 | 0.9691 | 0.5375 |
| Restaking | 2 | 0.0246 | 0.1507 |
| Risk Curators | 1 | 2.9747 | 0.7660 |
| RWA | 9 | 0.2748 | 0.2560 |
| Staking Pool | 2 | 0.0018 | 0.1431 |
| Token Locker | 2 | 9.5204 | 1.2000 |
| Yield | 9 | 0.1914 | 0.1983 |
| Yield Aggregator | 4 | 0.1510 | 0.1824 |

Two rows show why the shrinkage and the clamp matter:

- **Prediction Market** has a single comparable with a multiple of 400.20
  (a tiny-TVL protocol with a large market cap). Unshrunk it would value every
  prediction market at 400× TVL. Shrunk toward 0.2138 and clamped, the ratio
  used is 1.20.
- **Risk Curators** has a single comparable at 2.9747; shrunk, it is 0.7660 —
  the ratio behind the top three rows.

## 4. Worked example — rank #1, Steakhouse Financial

Snapshot figures: TVL $2,753,981,495 · category Risk Curators · 7-day change
−2.1935% · listed 2025-05-20 → age 543 days.

```
ratio    = 0.7660   (Risk Curators, 1 comparable at 2.9747, shrunk to global 0.2138)
growth   = 1 + 0.40 × (−2.1935 / 100) = 0.9912
maturity = 0.75 + 0.25 × 543 / 1095   = 0.8740
implied  = round(2,753,981,495 × 0.7660 × 0.9912 × 0.8740)
         = $1,827,512,226
```

## 5. Top 10 of the board

| # | Protocol | Category | TVL | 7d | Ratio | Implied value |
|---:|---|---|---:|---:|---:|---:|
| 1 | Steakhouse Financial | Risk Curators | $2,753,981,495 | −2.19% | 0.7660 | $1,827,512,226 |
| 2 | Sentora Curator | Risk Curators | $2,757,585,593 | +2.37% | 0.7660 | $1,797,373,166 |
| 3 | Gauntlet | Risk Curators | $1,577,685,462 | +5.65% | 0.7660 | $1,080,051,107 |
| 4 | Polymarket International | Prediction Market | $320,193,439 | −1.08% | 1.2000 | $382,569,631 |
| 5 | Nonce Capital | Risk Curators | $513,783,671 | −9.74% | 0.7660 | $287,557,574 |
| 6 | Veda | Onchain Capital Allocator | $1,563,415,482 | −8.29% | 0.1467 | $198,307,414 |
| 7 | USDD | CDP | $1,055,793,606 | −2.81% | 0.1945 | $180,609,685 |
| 8 | RockawayX | Risk Curators | $292,506,628 | −2.55% | 0.7660 | $178,131,552 |
| 9 | Hyperithm | Risk Curators | $221,638,535 | −4.38% | 0.7660 | $145,782,173 |
| 10 | Hive Protocol | Chain | $198,776,765 | −10.18% | 0.7763 | $142,280,954 |

## 6. Farm plans

Every row carries six steps, generated from the protocol's own record —
category, chains, TVL and age — never from a hand-kept list of names:

1. **Wallet** — a fresh wallet holding only the farming capital plus gas on
   the protocol's main chain; seed phrase stored offline.
2. **Core action 1** — the category's main action (supply as collateral for
   Lending/CDP, provide liquidity for Dexs/Yield, stake for staking, deposit
   margin for perps, mint for RWA/stablecoins, …) with a capital tier set by
   TVL ($200 ≥ $1B TVL, $150 ≥ $250M, $100 ≥ $100M, else $50).
3. **Core action 2** — a second action, on the protocol's second chain when it
   has one (borrow against the deposit, weekly swap, bridge back, claim
   rewards, …).
4. **Weekly cadence** — one qualifying action a week, checking the protocol's
   own points/rewards page to confirm the activity counted.
5. **Hold** — hold at least 30–60 days (60 if the protocol is under 180 days
   old, 45 if under a year, else 30) so the activity spans more than one
   snapshot.
6. **Exit safely** — claim only through the protocol's own site, never pay a
   fee to claim, withdraw in two tranches, log every transaction hash.

Gas is estimated per chain (Ethereum about $3–$8 a transaction; Solana / Sui /
Aptos / Near under $0.10; most others $0.20–$2). Every step states its cost
and its time.

## 7. What this radar does not claim

- It does not predict whether or when any protocol issues a token.
- It invents no token price: an implied value is a TVL multiple, not a quote.
- "Records no token" describes the DefiLlama record, not the world.
- A farm plan is a starting point, not a guarantee of any reward; check the
  protocol's own pages, mind gas and smart-contract risk, and never pay to
  claim.

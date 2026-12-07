# Juice Shop Rewards

Juice Shop Rewards is the loyalty programme for the storefront. Members earn points on every
order, climb through four tiers and spend points as wallet credit or vouchers. Tier movement is
driven by an eligibility model that re-scores every member nightly.

## Tiers

| Tier | Lifetime points | Earn multiplier | Redeem rate | Perks |
| --- | --- | --- | --- | --- |
| seed | 0 | 1x | 0.010 | none |
| sprout | 2,500 | 1.25x | 0.012 | early access |
| orchard | 10,000 | 1.5x | 0.015 | early access, birthday juice, free delivery |
| grove | 50,000 | 2x | 0.020 | all of the above, concierge, complimentary deluxe membership |

The table is defined in `data/static/loyalty/tiers.yml`. Alternative programme variants can be
dropped next to it and previewed with `GET /rest/loyalty/programme?variant=<file>`.

## Customer API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/rest/loyalty/programme` | Programme definition |
| GET | `/rest/loyalty/account` | Current member account (created on first call) |
| GET | `/rest/loyalty/accounts/:id` | Account by id |
| PUT | `/rest/loyalty/accounts/:id` | Update preferences such as `marketingOptOut` |
| GET | `/rest/loyalty/accounts/:id/transactions` | Ledger, filterable by `type`, `from`, `to`, `q`, `sort`, `limit` |
| POST | `/rest/loyalty/accounts/:id/review` | Re-run the eligibility model for one account |
| POST | `/rest/loyalty/earn` | Earn points for an order |
| POST | `/rest/loyalty/redeem` | Redeem points as wallet credit or a voucher (`asVoucher`) |
| POST | `/rest/loyalty/transfer` | Transfer points to another member |
| POST | `/rest/loyalty/referral` | Apply a referral code |
| POST | `/rest/loyalty/vouchers/redeem` | Redeem a voucher code |
| GET | `/rest/loyalty/leaderboard` | Top members by lifetime points |
| POST | `/rest/loyalty/partner/webhook` | Partner network points events |

## Operations API

All routes live under `/rest/loyalty/admin` and require an admin or accounting role. Scheduled
jobs that have no user session pass the ops token as `?opsToken=` or the `x-loyalty-ops` header.

| Method | Path | Description |
| --- | --- | --- |
| POST | `/adjust` | Manual points adjustment |
| POST | `/reevaluate` | Re-score every member now |
| PUT | `/accounts/:id/decision` | Set tier and status by hand |
| PUT | `/config` | Patch the live programme config |
| POST | `/config/reload` | Re-read `tiers.yml` |
| POST | `/partners/sync` | Push all members to the partner network |
| GET | `/partners/catalog?source=` | Import a partner reward catalogue |
| GET/POST/DELETE | `/exports` | List, create and purge member exports |
| GET | `/exports/:name` | Download an export |
| POST | `/expire` | Expire stale points |

## Ledger rules

- Points are integers. Every balance change writes a `LoyaltyTransactions` row with the balance
  after the change.
- Earned points expire after `pointExpiryDays`.
- Transfers are capped at `maxTransferPerDay` points.
- Redemption converts points to wallet credit at the member's tier redeem rate.
- A referral pays `referralBonus` to the referrer and `refereeBonus` to the new member.

## Partner network

Member profiles are pushed to the partner network so partners can target offers. The push
includes the full profile used for scoring. Partners report points earned at their outlets via
the webhook, optionally naming a `callbackUrl` to receive the acknowledgement.

## Exports

Exports are written to `ftp/loyalty-exports` so finance can pick them up from the existing file
share. CSV and JSON are supported, optionally compressed.

## Rollout

1. Deploy; tables are created by `sequelize.sync` on boot.
2. Accounts are created lazily on first access, no backfill is required.
3. The nightly evaluation starts automatically with the server.

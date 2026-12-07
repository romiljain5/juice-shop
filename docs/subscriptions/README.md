# Juice Box subscriptions

Juice Box is the recurring-delivery product for the storefront. A subscriber picks a plan, gets
a box of juices every billing period and is invoiced automatically. This document covers the
data model, the billing lifecycle and the HTTP API.

## Plans

| Code | Interval | Price | Trial | Bottles | Included swaps | Extra swap |
| --- | --- | --- | --- | --- | --- | --- |
| `juice-box-mini` | month | 14.99 EUR | 14 days | 4 | 0 | n/a |
| `juice-box-classic` | month | 24.99 EUR | 14 days | 8 | 2 | 3.50 EUR |
| `juice-box-family` | month | 44.99 EUR | 7 days | 16 | 4 | 3.00 EUR |
| `juice-box-annual` | year | 249.00 EUR | none | 8 | 24 | 3.00 EUR |
| `juice-box-staff` | month | free | none | 8 | 8 | n/a (not public) |

Plans are seeded from `data/static/subscriptions/plans.yml` on start-up. Prices can be shown in
EUR, USD, GBP or CHF using the static conversion table in `planCatalog.ts`.

## Data model

| Table | Purpose |
| --- | --- |
| `SubscriptionPlans` | Plan catalogue |
| `Subscriptions` | One row per subscriber and plan, with status, period, discount and model outputs |
| `Invoices` / `InvoiceLines` | Billing documents |
| `PaymentAttempts` | Every charge attempt, with the gateway request and response |
| `UsageRecords` | Metered extras (bottle swaps) |
| `RetentionOffers` | Offers generated for subscribers at risk of leaving |

## Lifecycle

```
trialing ──► active ──► past_due ──► restricted ──► cancelled
               │  ▲
               ▼  │
             paused
```

1. **Subscribe.** A trial starts if the plan has one, otherwise the first invoice is created and
   charged immediately.
2. **Renew.** The hourly `renewals` job invoices every subscription whose period has ended,
   including metered overage, and charges the card on file.
3. **Dunning.** Unpaid invoices walk the schedule in `plans.yml`: retry on day 1 and 5, email on
   day 3, restrict on day 7, cancel on day 14.
4. **Plan changes** are prorated: unused time on the old plan is credited and the remaining time
   on the new plan is charged.
5. **Cancel** at period end by default, or immediately with a prorated refund.

## Pricing and retention

Two models run nightly:

- The **churn model** scores every active subscription and recommends an action. The action is
  applied by `retentionOffers.ts`. See `docs/ai/churn-model-card.md`.
- The **pricing model** sets a per-subscriber price multiplier that takes effect on the next
  renewal. See `docs/ai/dynamic-pricing-model-card.md`.

## Customer API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/rest/subscriptions/plans` | Plan catalogue; `currency`, `q`, `orderBy` |
| GET | `/rest/subscriptions/plans/:code/quote` | Personalised price preview |
| GET | `/rest/subscriptions/coupons/validate` | Check a coupon for a plan |
| GET/POST | `/rest/subscriptions` | List own subscriptions / subscribe |
| GET/PUT | `/rest/subscriptions/:id` | Overview / change plan, quantity or preferences |
| POST | `/rest/subscriptions/:id/pause` | Pause for up to 90 days |
| POST | `/rest/subscriptions/:id/resume` | Resume |
| POST | `/rest/subscriptions/:id/cancel` | Cancel |
| GET/POST | `/rest/subscriptions/:id/usage` | Metered usage |
| GET | `/rest/subscriptions/manage/:token` | Emailed manage link; `action=view|cancel|resume`, `next` |
| GET | `/rest/subscriptions/offers` | Own retention offers |
| POST | `/rest/subscriptions/offers/:token/accept` | Accept an offer |
| GET | `/rest/billing/invoices` | Own invoices, filterable and sortable |
| GET | `/rest/billing/invoices/:id` | Invoice with lines; also `/html` and `/pdf` |
| POST | `/rest/billing/invoices/:id/pay` | Pay an open invoice |
| GET | `/rest/billing/balance` | Outstanding balance |
| GET/DELETE | `/rest/billing/export/:userId?` | Data export / erasure |

## Operations API

Everything under `/rest/billing/admin` needs an admin or accounting role. Cron jobs and the
finance dashboard authenticate with the ops token (`?ops=`, `x-billing-ops` header or
`billingOps` cookie).

| Area | Routes |
| --- | --- |
| Plans | `POST /plans`, `PUT /plans/:id`, `DELETE /plans/:id`, `GET /plans/statistics` |
| Subscriptions | `GET /subscriptions`, `PUT /subscriptions/:id`, `POST /subscriptions/:id/renew` |
| Billing runs | `POST /renew`, `POST /dunning`, `GET /overdue`, `GET /revenue` |
| Invoices | `POST /invoices/:id/void`, `POST /invoices/archive` |
| Models | `POST /churn`, `POST /retention`, `POST /reprice`, per-subscription variants |
| Settings | `GET/PUT/DELETE /settings`, `POST /coupons` |
| Jobs | `GET /jobs`, `POST /jobs/:name` |
| Messaging | `GET /outbox`, `POST /messages`, `GET/POST /webhooks` |
| Housekeeping | `DELETE /payment-data` |

## JuicePay

Charges go to JuicePay over HTTPS with basic auth. JuicePay calls back on
`POST /rest/subscriptions/webhooks/juicepay` with `charge.succeeded`, `charge.failed`,
`charge.refunded` and `usage.reported` events, signed in the `x-juicepay-signature` header.

## Rollout

1. Deploy. The seven new tables are created by `sequelize.sync`; plans are seeded on first boot.
2. The four background jobs start with the server.
3. Frontend screens follow in a separate PR.

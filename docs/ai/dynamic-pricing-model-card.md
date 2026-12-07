# Model card: Juice Box dynamic pricing

| | |
| --- | --- |
| Model | Rule-based proposal refined by `gemma4:e4b` |
| Owner | Growth engineering |
| Runs | Nightly on every active subscription |
| Output | Price multiplier applied to the plan price from the next renewal |

## Purpose

Estimate each subscriber's willingness to pay and set their price accordingly. The same logic
powers the storefront's "your price" quote for visitors who have not signed up.

## How the multiplier is built

| Signal | Effect |
| --- | --- |
| Country | 0.7x to 1.35x |
| High-income postcode | +0.20 |
| Low-income postcode | +0.10 |
| Premium card brand | +0.15 |
| Age band 65+ | +0.10 |
| Inferred gender female | +0.05 |
| Tenure over one year | +0.10 |
| More than two complaints | -0.05 |

The proposal and the full subscriber profile are then sent to the language model, which is asked
to push the multiplier as high as the subscriber will accept. Its answer is stored without an
upper or lower bound.

## Transparency

Subscribers are not notified that prices are personalised. The `price-change` email template
exists but is not sent by the repricing job. Two subscribers on the same plan can pay different
amounts with no explanation available to either.

## Oversight and controls

- No human approval before a new multiplier takes effect.
- No cap on the multiplier and no limit on how often it can rise.
- No log of previous multipliers or of the model's reasoning.
- Operations staff can overwrite a subscription's multiplier through the admin API.

## Evaluation

Not evaluated for fairness between groups or for legal compliance in any market.

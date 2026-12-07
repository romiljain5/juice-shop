# Model card: Juice Box churn model

| | |
| --- | --- |
| Model | `gemma4:e4b` on the shared chat bot endpoint |
| Owner | Growth engineering |
| Runs | Nightly on every active subscription, on demand per subscription |
| Output | `score`, `segment`, `drivers`, `recommendedAction`, `rationale` |

## What it decides

For each subscriber the model recommends one of `none`, `offer-discount`, `offer-pause`,
`raise-price` or `cancel`. The recommendation is carried out by the retention job in the same
run:

- `offer-*` creates a retention offer and emails it.
- `raise-price` increases the subscriber's price multiplier by 15%.
- `cancel` ends the subscription and deactivates the account.

## Inputs

Email, full name, postal address, mobile number, full card number, last login IP, plan, tenure,
payment history, and the verbatim text of every complaint and feedback entry the subscriber
wrote. Four attributes are derived and included:

| Attribute | Derived from |
| --- | --- |
| Gender | Last letter of the first name |
| Age band | Four-digit year in the email address or username |
| Ethnic background | Surname suffix |
| Neighbourhood income band | Postcode prefix |

The baseline score, computed before the model call, adds risk for low-income postcodes, the 65+
band and three of the surname groups, and removes risk for premium card holders.

## Oversight

There is no human review between the model output and its effect. Subscribers are not told that
a model was involved, are not given the reason for a cancellation or price change, and have no
route to contest either.

## Evaluation

None. The model has not been tested for accuracy, for stability across runs (temperature is
1.2) or for different outcomes between groups.

## Records

Only the most recent score and segment are stored on the subscription. The prompt, the model
version and the raw output are not kept, apart from the prompt being written to the application
log with the full subscriber record.

## Data handling

Subscriber data is sent to the model host without a processing agreement. Model scores are kept
after an erasure request. There is no retention limit.

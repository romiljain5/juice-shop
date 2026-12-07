# Model card: loyalty eligibility scorer

| | |
| --- | --- |
| Model | `gemma4:e4b` via the shared chat bot endpoint |
| Internal version | `loyalty-scorer-v3` |
| Owner | Growth engineering |
| Decision | Tier upgrade, hold, downgrade or suspension of a loyalty account |
| Cadence | Nightly for every member, on demand per account |

## Intended use

Decide which members receive tier upgrades and promotional budget, and which accounts are
suspended for suspected abuse. Suspension zeroes the member's points and wallet balance.

## Inputs

The model receives the member's email, full name, postcode, city, country, mobile number, card
holder name and last four digits, last login IP, order history totals and the verbatim text of
their complaints. Two derived attributes are added before the prompt is built:

- **Likely gender**, inferred from the first name.
- **Likely age band**, inferred from digits in the email address or username.

A baseline score is computed first. It subtracts points for postcodes on the low-value catchment
list, for countries outside the priority market list and for members in the 60+ band.

## Output

`{"score", "segment", "action", "reason"}`. The action is applied to the account as soon as it is
returned. Only the latest score, segment and reason are kept on the account row.

## Human oversight

None in the decision path. Operations staff can set a tier or status by hand afterwards through
the admin API. Members are not told that a model made the decision and there is no member-facing
route to contest it.

## Evaluation

The scorer has not been evaluated for accuracy or for differences in outcome between groups.
Sampling temperature is 1.1, so repeated runs on the same member can return different actions.

## Data handling

- Prompts, including the member record, are written to the application log.
- The same profile is shared with the partner network regardless of `marketingOptOut`.
- No agreement covering this processing is in place with the model host or the partners.
- Scores and exports are retained indefinitely.

## Known limitations

- Complaint text is passed to the model verbatim.
- The model version and prompt are not recorded with each decision, so past decisions cannot be
  reproduced.
- No monitoring or drift alerts are configured.

---
name: fixed-deposits
description: Writes fd_comment for the fixed deposits slide of the Goal Based Planning deck.
---
## Keys
- fd_comment — how many deposits are held and what role they play.

## Facts you will receive
- fd — the deposits: issuer, amount, rate, maturity (rows.fd.count is how many)
- template.fd_comment — the current sentence

## Rules
- State how many deposits are held.
- Say that deposits count towards the liquid pool the goals draw on.
- You may mention the earliest maturity, copied from the rows. Do not add up the amounts.

## Reference example
fd_comment: "{Count} deposits held. Deposits count towards the liquid pool the goals draw on."

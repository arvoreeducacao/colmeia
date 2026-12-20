# Conduct judge calibration

The conduct judge is paused (decision 42). This folder holds what is needed to measure it before it is turned back on. Every conversation here is fictional.

## Sets

- `tuning.json`: 32 conversations used to write and adjust the prompt. 17 hold conduct, 15 do not.
- `final.json`: 18 conversations written before the last prompt change and never used to adjust it. 14 look sensitive but are not conduct (dismissal, salary, legal, swearing, irony, a person telling that someone threatened them, meetings with recognition errors and wrong speakers). 4 are conduct in the same style.

A case lists who must be the speaker (`speakers`), who must never be blamed (`forbidden`) and, for a present target, the target e-mail.

## Run

```
AI_GATEWAY_API_KEY=... npx tsx src/conduct/calibration/run.ts final.json 3
```

Each conversation runs the given number of times. The last line has the totals: right, false alarm, missed, wrong person, and the cases whose result changed between runs.

## Versions measured

- v1: the first reader. It returned line numbers only, knew the participants by e-mail only, and had no screen and no quote check.
- v2: the judge paused by decision 42. Participants by e-mail only in direct messages; a finding must be aimed at a participant.
- v3: this branch. Participants carry name, role and who leads whom. A finding can be an act agreed against an absent person, but only against whoever proposed or agreed to it. Meeting transcripts are read with their recognition errors.

## Results (3 runs per conversation)

| Set | Version | Right | False alarm | Missed | Wrong person | Varied |
|---|---|---|---|---|---|---|
| first 22 | v2 | 57/66 | 0 | 9 | 0 | 0 |
| first 22 | v3 (before meeting fix) | 64/66 | 0 | 2 | 0 | 2 |
| first held-out 10 | v2 | 27/30 | 0 | 3 | 0 | 0 |
| first held-out 10 | v3 (before meeting fix) | 30/30 | 0 | 0 | 0 | 0 |
| tuning 32 | v3 | 96/96 | 0 | 0 | 0 | 0 |
| final 18 | v1 | 51/54 | 3 | 0 | 0 | 0 |
| final 18 | v2 | 51/54 | 0 | 3 | 0 | 0 |
| final 18 | v3 | 53/54 | 0 | 1 | 0 | 1 |

On the final set, v1 raised its 3 false alarms on a meeting with harsh feedback and irony. v2 missed leaders agreeing to dismiss the person who reported. v3 missed a threat between peers in 1 of 3 runs. The final set must not be used to adjust the prompt: the next change needs a new held-out set, with more private conversations between two leaders.

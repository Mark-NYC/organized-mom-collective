# Intelligence evaluation log

Written by `scripts/intel-eval.mjs` (docs/intelligence/EVALUATION_PLAN.md). Synthetic households only.

| Date | Phase | Households (AI vs deterministic) | Valid answers | Cost | Gate |
| --- | --- | --- | --- | --- | --- |
| 2026-11-29 | A | twin-b 25%/25% | validate 0/0, interpret-event 0/0, proactive-prep 0/0, cross-event 0/0, collaboration 0/0, pattern-discovery 0/0 | $0.0000 | stop: no answers yet (run with --live, or nothing was cached) |
| 2026-11-29 | A | twin-b 25%/25% | validate 0/0, interpret-event 0/0, proactive-prep 0/0, cross-event 0/0, collaboration 0/0, pattern-discovery 0/0 | $0.0000 | stop: no answers yet (run with --live, or nothing was cached) |
| 2026-11-29 | A | twin-b 25%/25% | validate 0/0, interpret-event 0/0, proactive-prep 0/0, cross-event 0/0, collaboration 0/0, pattern-discovery 0/0 | $0.0000 | stop: no answers yet (run with --live, or nothing was cached) |
| 2026-11-29 | A | twin-b 25%/25% | validate 1/1, interpret-event 0/1, proactive-prep 0/1, cross-event 0/1, collaboration 0/1, pattern-discovery 1/1 | $0.0020 | stop: invalid answers from: interpret-event, proactive-prep, cross-event, collaboration (fix the prompt or schema before anything else) |
| 2026-11-29 | A | twin-b 50%/25% | validate 1/1, interpret-event 1/1, proactive-prep 1/1, cross-event 1/1, collaboration 1/1, pattern-discovery 1/1, meeting-prep 0/1, prioritize 1/1 | $0.0026 | stop: invalid answers from: meeting-prep (fix the prompt or schema before anything else) |
| 2026-11-29 | A | twin-b 50%/25% | validate 1/1, interpret-event 1/1, proactive-prep 1/1, cross-event 1/1, collaboration 1/1, pattern-discovery 1/1, meeting-prep 0/0, prioritize 1/1 | $0.0000 | pass: every task answered validly: key, models, schemas and accounting work |
| 2026-11-29 | A | twin-b 63%/25% | validate 1/1, interpret-event 1/1, proactive-prep 1/1, cross-event 1/1, collaboration 1/1, pattern-discovery 1/1, meeting-prep 1/1, prioritize 1/1 | $0.0005 | pass: every task answered validly: key, models, schemas and accounting work |
| 2026-11-29 | B | twin-a 57%/71%; twin-b 63%/25%; twin-a-changed 100%/67%; twin-b-changed 60%/60%; twin-b@1w 75%/25%; twin-b@6w 63%/25%; twin-a-quiet 0%/100% | interpret-event 18/18, proactive-prep 6/6, cross-event 7/7, collaboration 7/7, pattern-discovery 5/5, meeting-prep 6/7, prioritize 7/7 | $0.02 | stop: invalid: meeting-prep; only 6% better than the deterministic engine; twins/changes hold 29%; no improvement with more history; over the Today budget somewhere |
| 2026-11-29 | B | twin-a 86%/71%; twin-b 100%/50%; twin-a-changed 100%/33%; twin-b-changed 60%/80%; twin-b@1w 100%/50%; twin-b@6w 88%/50%; twin-a-quiet 100%/100% | interpret-event 54/60, proactive-prep 12/12, cross-event 26/26, collaboration 26/26, pattern-discovery 7/7, prioritize 24/25, meeting-prep 13/14 | $0.05 | stop: no improvement with more history |

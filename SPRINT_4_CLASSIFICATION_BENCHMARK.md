# Sprint 4 Classification Benchmark

**Date:** 2026-08-24  
**Verdict:** BLOCKED for live AI; PASS for offline fallback execution

## Environment

- `OPENROUTER_API_KEY`: not configured.
- Therefore AI calls correctly degraded to the static fallback. No AI or hybrid-improvement claim can be made from this run.
- The local database has not received migration 004: `classification_reviews.company_id` is absent. Review persistence logged the expected database error and classification continued safely.

## 17-item labelled dataset result

| Classifier | Top-1 | Chapter | Heading | Confidence distribution | Fallback rate | AI/static agreement | Review-required rate |
|---|---:|---:|---:|---|---:|---:|---:|
| Static/fallback path | 23.5% (4/17) | 70.6% (12/17) | Not measured by current fixture | Mean 57.4%; min 36%; max 85% | 100% | N/A | UNVERIFIED |
| AI classifier | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Hybrid classifier | BLOCKED (degraded to static fallback) | BLOCKED | BLOCKED | BLOCKED | 100% | BLOCKED | BLOCKED |

The older 41.2% value is a historical baseline, not a result reproduced in this environment. The current offline run is a regression against that figure and must be investigated before any static-quality claim is made.

## Cargo category exploration

`node server/customs/testing/sprint4CargoCases.test.js` executed five realistic descriptions: hides, vehicles, industrial equipment, electrical goods, and general commercial goods. All are deliberately labelled **UNVERIFIED** because no authoritative tariff ground truth was supplied. The low-confidence vehicle and general-goods results reinforce the need for human review and better description capture.

## Required follow-up

1. Apply migrations 003, 004, and 005 to the deployment database.
2. Configure `OPENROUTER_API_KEY` only on the server.
3. Re-run `node server/customs/testing/aiClassifier.test.js` and record static, AI, and hybrid metrics separately.
4. Add authoritative HS labels for the five cargo-category cases before treating them as accuracy tests.

# Study 83 · Progressive review of frozen probability reports

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/1cd360501fd247059fe30e1157ae9fc3461120b6/docs/study-83-plan.md) · [Plans and transport paths before scoring](https://github.com/symmetryseeker/dsh-akn-plugin/tree/fb749dc4905451221449e85e005adbb0790f7136/scripts/studies/progressive) · [Report](../../../docs/progressive-study-83.md)

Run from the repository root with the pinned pnpm dependencies, Node 24 and Python 3.11 or newer. No network access, third-party Python packages or original archives are needed after installing the repository dependencies.

```sh
pnpm build
node --test test/progressive-review.test.mjs
node scripts/studies/progressive/run.mjs --check
python3 -B scripts/studies/progressive/replay.py --synthetic
python3 -B scripts/studies/progressive/replay.py --check
python3 -B scripts/studies/progressive/score.py --check
python3 -B scripts/studies/progressive/accounting.py --check
python3 -B scripts/studies/progressive/figure.py
git diff --exit-code -- assets/progressive-83.svg
```

## What is verified

- pins.json binds the implementations, design and the previous study's panels. Calibration labels fit the plans. Only score.py and the post-score accounting use admission labels. The original public files contain those labels, so the public sequence is an audit trail without independent custody.
- routes.json stores the method per source, T, F and V pairs and one record per receiver and admission item. Each record holds the ordered D pair, score numerator and denominator, answers in OPTFVDSR order, and three transport traces. R holds all pair outcomes. Score each and average them to recover the expected result of one uniform random pair. The traces are full, serial and progressive, each stored as [byte count, steps]. A step is three times the position in the pair plus the request operation.
- replay.py reconstructs the selected pairs, answers, payloads and stops independently. For each dataset the SHA-256 transcript covers receiver-major, then item-major, then mode-major order. Each response contributes its zero-based source byte, operation byte and payload to the digest. The source byte is audit metadata. Only the operation and payload count as application bytes on the authorized channel. opportunity.json limits D versus T improvements under one shared truth per item.
- summary.json reports paired outcomes and family summaries. accounting.py separately recomputes path lengths and D versus T gains and losses. The break-even header overhead is a post-score accounting identity. The figure and accounting script were added after registration.

## Format for independent implementations

Reports are integer vectors summing to 4096. Operation 0 encodes the full vector. For operation 1 take each component divided by 256, rounded down, then append enough slack to sum to 16. Given a vector of k parts with total m, number its k−1 separators from 1. Separator i is at zero-based position sᵢ equal to the sum of the first i parts plus i−1. Its contribution to the rank is C(sᵢ,i). Encode the sum as an unsigned big-endian integer with the minimum fixed byte width sufficient for ranks from 0 to C(m+k−1,k−1)−1. Operation 2 supplies the low bytes of the first K−1 original components after a prefix. The sum fixes the last component.

The client handles one authorized item at a time. The trusted host pins the immutable reports, associates each authorized response with its source, revision and item, supplies a current scope check at every step and enforces non-reuse across instances. Complete historical panels are required for counterfactual routing. No plugin, service or traffic policy is enabled by replaying this study.

Development results reuse the admission slice from study 82. The wire screen concerns application payload bytes under a fixed decision rule. Transport headers, latency, training and service costs need separate measurement. This is not independent replication on new tasks or evidence of an online agent accuracy gain.

# Study 87 · Reciprocal review on GSM8K

[Analysis plan](https://github.com/symmetryseeker/dsh-akn-plugin/blob/d959580c85194bba0d184a53d2c2a42c4de76abe/docs/study-87-plan.md) · [Label-free decision freeze](https://github.com/symmetryseeker/dsh-akn-plugin/tree/fc6c9908d2e4f83b1ff752f08923cbb35bbc7701/scripts/studies/exchange) · [Report](../../../docs/exchange-study-87.md)

These are historical answer combinations from [Brown et al.](https://arxiv.org/abs/2407.21787), [ScalingIntelligence/monkey_business](https://huggingface.co/datasets/ScalingIntelligence/monkey_business/tree/a9f8f73bcd6948a57ed922cba4e48062ef95f553) and the [GSM8K test set](https://github.com/openai/grade-school-math/tree/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/data). No new model queries. Codes and counts are derived from public data. Neither prompts nor response text are included.

## Offline checks

Run at the repository root with the locked dependencies installed, Node 24 and Python 3.12. Python uses the standard library.

```sh
pnpm build
node --test test/reciprocal-review.test.mjs
node scripts/studies/exchange/run.mjs --check
python -B scripts/studies/exchange/score.py --check
node scripts/studies/exchange/audit.mjs
python -B scripts/studies/exchange/figure.py
git diff --exit-code -- assets/exchange-87.svg
```

To independently reconstruct from about 702 MB of pinned public archives, use an empty local directory under .work. The first command downloads only absent files in resumable ranges. The second runs offline.

```sh
python -B scripts/studies/exchange/build.py .work/87/cache --fetch --check
python -B scripts/studies/exchange/build.py .work/87/cache --truth --check
```

The source JSON bundles answers and grades. The blind pass checks the length of the grade array and never uses grade values. It extracts public question text for identification, prompt digests for matching and output equality for voting. The label pass reconstructs the same patterns before joining the official reference answers. [sources.py](./sources.py) pins upstream byte counts and SHA-256 values. [digests.json](./digests.json) covers the derived files with LF newlines.

## Data dictionary

- [roster.json](./roster.json) lists original zero-based test indices. Both archives contain the same 127 questions. Study 02 already used two.
- [patterns.csv](./patterns.csv) counts item and eight-position signatures. The first four positions are 8B samples and the last four 70B samples. Zero denotes a missing extraction. Positive digits are arbitrary within-signature equality codes in order of first appearance. They are never vote weights. Each item has 2,500 non-overlapping groups.
- [choices.csv](./choices.csv) has one row for every distinct signature. The request bit is the 8B disagreement trigger. A two-character result always places the 8B receiver first. P is private, A bilateral, D disagreement, F local tie preference, C preferred source only and H reuse of the full 70B local result. R is an analytic mixture.
- [truth.csv](./truth.csv) partitions each pattern by the correct digit. A value of 9 indicates that no valid candidate matches the official answer. A missing response never earns credit.
- [by-question.csv](./by-question.csv) contains counts per question. A trailing 0 is 8B and 1 is 70B. Gains and losses compare A to the named arm. Agreement is the recipient's own first two matching valid answers. For D the trigger is always computed on 8B. [summary.json](./summary.json) gives question-level intervals and traffic.

[run.mjs](./run.mjs) uses the isolated client on anonymous signatures. [score.py](./score.py) separately reconstructs the choices and validates all partitions. [audit.mjs](./audit.mjs) recomputes paired changes, critical intervals and tail probabilities using numerical integration. CI uses the frozen derived data and does not fetch the upstream files.

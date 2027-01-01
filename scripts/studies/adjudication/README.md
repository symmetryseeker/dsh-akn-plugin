# Study 88 · Guarded adjudication on MATH

[Locked analysis](https://github.com/symmetryseeker/dsh-akn-plugin/blob/19a73d68458a907eff0c3309dea630d4c13dc433/docs/study-88-plan.md) · [Decisions before grade linkage](https://github.com/symmetryseeker/dsh-akn-plugin/tree/27679ebbb13b3935e2410a0da4d65f4c14505e7b/scripts/studies/adjudication) · [Report](../../../docs/adjudication-study-88.md)

## Offline verification

Run from the repository root after installing locked dependencies. Node 24 and Python 3.12 suffice. No network, paid inference or external scoring is needed for the default checks.

```sh
pnpm build
node --test test/guarded-adjudication.test.mjs
node scripts/studies/adjudication/run.mjs --check
python -B scripts/studies/adjudication/score.py --check
node scripts/studies/adjudication/audit.mjs
python -B scripts/studies/adjudication/figure.py
git diff --exit-code -- assets/adjudication-88.svg
```

For reconstruction from primary sources, the first command downloads about 1.34 GB of pinned public output plus the GSM8K test file for overlap checks. The remaining commands run against that cache. The raw verifier reads the pinned JSON by record boundary and counts the full weighted ballot directly, without using the anonymous signatures or the archived decision table.

```sh
python -B scripts/studies/adjudication/build.py .work/88/cache --fetch --check
python -B scripts/studies/adjudication/build.py .work/88/cache --grades --check
python -B scripts/studies/adjudication/verify_raw.py .work/88/cache
```

[Brown et al.](https://arxiv.org/abs/2407.21787) released [Llama 3 samples and per-response marks](https://huggingface.co/datasets/ScalingIntelligence/monkey_business/tree/a9f8f73bcd6948a57ed922cba4e48062ef95f553) for [MATH](https://arxiv.org/abs/2103.03874). [sources.py](./sources.py) verifies byte sizes and digests. The blind pass compares reference digests for identity and checks the length of the grade array. It uses no correctness values when constructing signatures. Raw texts, reference solutions and prompts remain outside the repository.

## Files

- [roster.json](./roster.json) contains original zero-based indices and exclusions. Each of 128 original questions contributes 1,250 blocks.
- [patterns.csv](./patterns.csv) groups equal outcomes within each question by anonymous 12-position signature. The first four positions are the primary 70B responses, the next four are the 8B responses, and the last four are additional 70B responses reserved for G. A zero character means extraction failed. Codes 1 to C in hexadecimal denote distinct nonempty strings in first-appearance order within a block. They contain no weights or labels.
- [choices.csv](./choices.csv) selects two original **positions**, in receiver order 70B and 8B. A hexadecimal digit from 0 to B selects a zero-based position. A dash indicates no answer. P is private, H delegates, A swaps, Q asks only on a tie or absence, T requests the peer's mode, U pools equally, W uses weights 5 and 1 and G uses eight 70B samples. A repeated position delivers one answer to both receivers.
- [grades.csv](./grades.csv) partitions each item and pattern by the bitmask of upstream marks. Bit j describes original position j. Each row counts blocks with that mask. A dash always scores zero. The [derived digests](./digests.json) use LF newlines.
- [by-question.csv](./by-question.csv) contains counts per question. Suffix 0 means 70B and 1 means 8B. Gains and losses are Q relative to each named comparator. Invalid inputs are counted by four-slot source group. Changes from H are counted once per block. [summary.json](./summary.json) reports mean accuracy as a fraction, intervals, logical reads and all paired changes.
- The [client](../../../packages/client/src/guarded-adjudication.ts) is exercised on each distinct pattern. [score.py](./score.py) independently reconstructs every action and checks the grade partition before scoring. The [JS audit](./audit.mjs) independently verifies selected-response counts and numerical Student tails. The [shared statistics code](../vote_replay.py) integrates very small upper tails directly to avoid rounding a nonzero p value to zero.

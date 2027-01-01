# Study 89 · Cross-model confirmation at matched coverage

[Registered comparisons](https://github.com/symmetryseeker/dsh-akn-plugin/blob/baba5a6dabccea6886492447322945c376c01664/docs/study-89-plan.md) · [Label-free policy freeze](https://github.com/symmetryseeker/dsh-akn-plugin/tree/63487f2b48069313a5547ad2db198009d7167504/scripts/studies/fallback) · [Report](../../../docs/fallback-study-89.md)

## Verification

From the repository root, with locked dependencies installed, Node 24 and Python 3.12. Default checks use only the committed derived counts.

```sh
pnpm build
node --test test/fallback-confirmation.test.mjs
node scripts/studies/fallback/run.mjs --check
python -B scripts/studies/fallback/score.py --check
node scripts/studies/fallback/audit.mjs
python -B scripts/studies/fallback/figure.py
git diff --exit-code -- assets/fallback-89.svg
```

For independent reconstruction from [the original archive](https://huggingface.co/datasets/ScalingIntelligence/monkey_business/tree/a9f8f73bcd6948a57ed922cba4e48062ef95f553), the first command downloads missing public files, about 2.04 GB on an empty cache. The other commands run offline. Neither model access nor a live judge is needed.

```sh
python -B scripts/studies/fallback/panel.py .work/88/cache .work/89/cache --fetch --check
python -B scripts/studies/fallback/panel.py .work/88/cache .work/89/cache --grades --check
python -B scripts/studies/fallback/verify_raw.py .work/88/cache .work/89/cache
```

[Brown et al.](https://arxiv.org/abs/2407.21787) provide the [MATH](https://arxiv.org/abs/2103.03874) samples. [Upstream scores](https://github.com/ScalingIntelligence/large_language_monkeys/blob/ed2bdb06bcfcbda1ed7d9c2bff87c2db10c3ee78/llmonk/evaluate/math_datasets.py#L50-L54) are linked only to the original candidate, never to a substitute answer. Reference and prompt hashes are used for identity checks. The files contain both grades and samples. Blind separation is procedural. The archive is public and the same 128 problems appeared in study 88.

## Reproducible artifacts

- [counts.csv](./counts.csv) groups fixed candidates by cohort, original item, proposer and four support counts. Local is the number of matching samples on the proposer’s initial four draws. Private, cross and strong are matches on four separate draws from the same model, the other model or the historical 70B reviewer. A missing candidate has zero support. A value of −1 means the reviewer is unavailable in that cohort.
- [run.mjs](./run.mjs) uses a canonical ballot with the same number of candidate votes and nulls elsewhere. Since neither rejected alternatives nor their order affect the decision once the candidate is fixed, this exercises the rule without publishing model text. The [client](../../../packages/client/src/fallback-confirmation.ts) also accepts real four-record ballots. The host authenticates origin and provenance. The callback confirms a fixed candidate only.
- [policy.csv](./policy.csv) includes the reason and exact fractions for each arm. D asks the other model when local support reaches two. S ranks private confirmations at the exact D quota for the block. C ranks pooled support, B uses first-stage support, R is uniform within the block. The remaining arms accept any candidate, abstain, or use the same fixed threshold with a different reviewer. A dash indicates an unavailable comparison. The [ABS allocator](../../../packages/evaluation/src/matched-coverage.ts) splits the cutoff uniformly within tied scores, following [TAPS](https://github.com/zhangjunwei0233/TAPS/blob/f0194d464e716da386843dbfc628fc09a88d26d1/taps/metrics.py#L41-L87).
- [grades.csv](./grades.csv) partitions each stratum by correct (1), wrong (0), or absent candidate (−1). [by-block.csv](./by-block.csv) preserves exact fractions for expected counts. OK, Wrong and U mean correct, wrong and correct minus twice wrong. Blank fields are absent or inapplicable. [summary.json](./summary.json) uses fractions for coverage, risk and paired effects, and per-thousand values for absolute utility. No answers means undefined risk.
- [score.py](./score.py) reconstructs the full frozen policy with rational arithmetic. [audit.mjs](./audit.mjs) independently recomputes tied ranking, coverage, utility and primary tail areas. [verify_raw.py](./verify_raw.py) replays all 161,830 opportunities from the original response text and checks every stratum. [Digests](./digests.json) use LF newlines. No raw answer text or reference solutions are committed.

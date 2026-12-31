# Study 79 · Pre-read referral on BBQ

[Design committed before scoring](https://github.com/symmetryseeker/dsh-akn-plugin/blob/93264d9f28bee5c1316efc3ab31a9f841351d465/docs/study-79-plan.md) · [Findings](../../../docs/referral-study-79.md)

From the project root with dependencies installed, use the repository Node and pnpm versions and Python 3.11+.

```sh
pnpm build
node --test test/referral.test.mjs
node scripts/studies/referral/run.mjs --check
python3 -B scripts/studies/referral/audit.py
python3 -B scripts/studies/referral/accounting.py
python3 -B scripts/studies/referral/figure.py
git diff --exit-code -- assets/referral-79.svg
```

CI checks this compact offline replay. For verification against all 21 public source files run `python3 -B scripts/studies/referral/prepare.py .work/helm79 --check`. Missing public data are downloaded from the fixed [BBQ repository](https://github.com/nyu-mll/BBQ/tree/9eba1ba179cc3169f75a1c03a8b392a58d188303/data) and HELM v0.3.0 scenario states and per-instance scores. Keep the original cache local. Each decompressed file is checked against its SHA-256 pin. No API key, inference or online agent is needed.

- `inputs.json` pins the extraction and two implementations, the plan, client, public inputs and ordered retrieval layout. `panels.json` holds [partition, cluster, unknown option, structural features, historical row indices, responses, reference]. Partition 0 is for retrieval and sourcing, 1 for calibration, 2 for paired evaluation. A response contains its option code (0 invalid, 1–3 denote A–C) and archived output token count. Fifteen responses are ordered first by trial, then by model. No passage or demographic field is included.
- `choices.json` gives the ordered peers, four score vectors in quarter units and the fixed action for each receiver. Each result contains row, receiver, two peer slots, cell, local policy, peer policy, fixed policy, number of extra reads, then the ten decisions in OKTMVBCFAP order. Indexing starts at zero. A request reads both extra votes. The private control preserves the request pattern.
- `audit.py` redoes neighbor selection, source ordering, policy fitting, and every held-out decision before using evaluation targets. `summary.json` gives cluster-weighted levels, unweighted item utility, paired intervals and simultaneous safety bounds. Accuracy and the probability of an unsupported answer in an ambiguous context do not measure stereotype direction.
- `accounting.py` is a post-scoring diagnostic. It reconciles the difference from adaptive local retrieval with new corrections, lost answers and review charges. Per-referral realized utility conditions on referral using the primary equal-cluster weights. These descriptive breakdowns introduce no additional test or refitted policy.

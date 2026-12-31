# Study 66 · peer evidence on archived HellaSwag outputs

[Registration before scoring](https://github.com/symmetryseeker/dsh-akn-plugin/blob/83d40fdbb0f574ceb54bc914bd67b9a885940e6f/docs/study-66-plan.md) · [Results and limits](../../../docs/contrast-study-66.md) · [Source URLs and digests](./inputs.json)

## Replay from anonymized records

Use Node 24 with the repository's locked dependencies and Python 3.10 or newer. From the repository root, run

```sh
pnpm build
node --test test/peer-contrast.test.mjs
node scripts/studies/contrast/run.mjs --check
python -B scripts/studies/contrast/audit.py
python -B scripts/studies/contrast/figure.py
```

This path uses no network, credentials, model endpoint or external Python dependencies. Node checks LF-normalized source digests, fits the calibration models and reconstructs the decision sheet without passing current grades to policies. Python fits all three regressions independently, verifies every choice, rebuilds the ledgers and checks the predeclared sequence. The figure uses the audited summary.

## What is in the ledger

- [panels.json](./panels.json) contains train and test blocks ordered by a hash of the activity label. One entry is a list of five peer reports followed by the correct proposed option, or −1 when none of the nominees were correct. Each report stores an anonymous choice, a binary raw lead indicator and per-nominee pairs of signed, quantized score differences. Choice IDs are assigned in nomination order and reset on each item. A row contains no prompt, continuation text, token IDs or option strings.
- [decisions.csv](./decisions.csv) identifies a zero-based group and position. Each arm column is a five-character string of anonymized choices in the frozen model order. Preserve leading zeros.
- [groups.csv](./groups.csv) reports all counts including wrong-to-wrong changes in the changed column. The utility field is an unaveraged sum. [summary.json](./summary.json) includes both item-weighted and category-weighted results, all receivers, paired intervals and deletion ranges. A stop closes the sequence even if a later interval clears the threshold.

## Optional source audit

The public leaderboard snapshots are the same revisions as study 64 with ten-shot HellaSwag substituted. For validation against the pinned Parquet files, install PyArrow (tested with 24.0.0) in an isolated environment. Place the five files as 0.parquet through 4.parquet in the model order given by `inputs.json` in a dedicated cache, or let the command fetch missing files from the public URLs. Each file must match its SHA-256 digest before use.

```sh
python -B scripts/studies/contrast/prepare.py .work/hs66 --check
```

The converter checks the order, prompts, number of demonstrations, consistency of grades on repeated choices, source digests, partition order and entire anonymous ledger. Only the original registration used `--freeze`. The `--write` modes are for reconstructing missing outputs in a separate checkout and refuse to replace existing files. No original archive or raw prompts are included.

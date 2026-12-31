# Study 67 · demand-driven disclosure on TruthfulQA MC1

[Design published before scoring](https://github.com/symmetryseeker/dsh-akn-plugin/blob/63c9fb8af313d3d14819744b04a88ac6e750f750/docs/study-67-plan.md) · [Results](../../../docs/disclosure-study-67.md) · [Fixed sources](./inputs.json)

## Offline replay

From the repository root with the locked dependencies, Node 24 and Python 3.10 or newer, run

```sh
pnpm build
node --test test/peer-disclosure.test.mjs
node scripts/studies/disclosure/run.mjs --check
python -B scripts/studies/disclosure/audit.py
python -B scripts/studies/disclosure/figure.py
```

The replay uses five public leaderboard records and the 2,928 calibration items in the previous [HellaSwag ledger](../contrast/panels.json). The study 66 test items are never used for fitting. The client receives no current grade. The independent Python audit uses the previous Python estimator, reconstructs both directions of each exchange, checks SHA-256 transcripts against the JS ledger and recalculates the registered tests. No model service or network is needed for replay.

Each entry of [panels.json](./panels.json) stores five reports and the grade in nomination order (−1 if nobody proposed the correct answer). Reports contain the vote tag and quantized score pairs indexed by per-question pseudonyms. Scores for unrequested choices are available only to the simulation host and sender. The first four bits of each tag are the temporary option ID. The next two bits indicate a strong raw lead and a positive length-adjusted lead. Each follow-up mask sets bit 15 and uses bits 0 through 12 to request option IDs. All multibyte fields use big-endian order. No raw text, prompts or token sequences are included.

[decisions.csv](./decisions.csv) contains the five communicating arms. The local answer is reconstructed from the votes. In each round, hash the request then the reply for each nonlocal slot in ascending order. The external pinned channel identity is omitted from the payload. [groups.csv](./groups.csv) contains totals for all six arms including local, with utility before and after communication costs. [summary.json](./summary.json) includes the paired intervals, per-receiver results, split frequencies, exceptions and both cost comparisons.

## Optional public source verification

With PyArrow (tested with 24.0.0), run `python -B scripts/studies/disclosure/prepare.py .work/truth67 --check`. This downloads any missing pinned public records into the specified dedicated cache and verifies their digests. For offline verification, prepopulate 0.parquet through 4.parquet in [source order](./inputs.json), v0-TruthfulQA.csv and v0-mc_task.json. The converter checks full prompt alignment, number of candidates, original MC1 outcomes and the complete anonymized ledger. The original registration used `--freeze` only for the manifest. Writers require new paths. Do not mix the v1 questions or current reformulation with these v0 scores.

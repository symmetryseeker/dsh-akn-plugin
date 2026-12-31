# Study 68 · validation before peer reads

[Plan committed before scoring](https://github.com/symmetryseeker/dsh-akn-plugin/blob/8a81a81dca5497f24d0ff085a84de920dff7fcb2/docs/study-68-plan.md) · [Report and limitations](../../../docs/admission-study-68.md) · [Pinned public sources](./inputs.json)

## Offline replay

Use the locked repository dependencies, Node 24 and Python 3.10 or newer. From the repository root, run

```sh
pnpm build
node --test test/receiver-admission.test.mjs
node scripts/studies/admission/run.mjs --check
python -B scripts/studies/admission/audit.py
python -B scripts/studies/admission/figure.py
```

The public, anonymous [panel](./panels.json) has three disjoint sets of text clusters. Each row holds five responses in first-nomination order, the strict answer key, and the HELM quasi-exact outcome. Invalid responses are −1. Unrepresented targets are −2. The client receives no current grade. No questions, option strings or free-text outputs are redistributed.

[Calibration](./calibration.json) lists the preselected single model's zero-based index, the five prior correct counts, integer weights, and validation rows. Each row contains the cluster count, mean, standard error and decision margin (the latter three multiplied by one million), followed by the admission decision. In [decisions.csv](./decisions.csv), read the last column as a string of peer slot IDs. It can start with zero or be empty. [groups.csv](./groups.csv) contains unaveraged counts and totals. [summary.json](./summary.json) gives both item and cluster averages and all registered risk checks.

The independent Python implementation recomputes the frozen admission table, every read path and selected answer. It checks the complete weighted tally even if the client stopped early. This is replay of public benchmark predictions with a hypothetical communication price. It does not assess medical practice or real-world network latency.

## Optional public archive audit

Run `python -B scripts/studies/admission/prepare.py .work/helm68 --check`. Missing files are fetched from the public Stanford release manifest and run directories pinned in [inputs.json](./inputs.json). For a fully local audit, prepopulate the cache with `lite_benchmark_output_releases_v1.9.0_runs_to_run_suites.json`, then `0-instances.json`, `0-display_predictions.json` and corresponding pairs for slots 1 through 4. SHA-256 checks precede use. The converter validates all option mappings and the one recorded disagreement between the two grades before reconstructing the anonymized ledger. Writers require fresh output paths. Only the original registration used `--freeze`.

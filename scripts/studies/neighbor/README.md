# Grouped entity review · Study 78

[Locked design](../../../docs/study-78-plan.md) · [Results and boundaries](../../../docs/neighbor-study-78.md)

Use the project Node and pnpm versions plus Python 3.11+ with the standard library. From the repository root, after installing dependencies, run the offline audit.

```sh
pnpm build
node --test test/neighbor.test.mjs
node scripts/studies/neighbor/run.mjs --check
python3 -B scripts/studies/neighbor/audit.py
python3 -B scripts/studies/neighbor/accounting.py
python3 -B scripts/studies/neighbor/figure.py
git diff --exit-code -- assets/neighbor-78.svg
```

The registration commit [86399f0](https://github.com/symmetryseeker/dsh-akn-plugin/commit/86399f0af86e48fca0cc06e8a47d8022ccdb9cb5) pins the selection, grading, extraction, analysis plan, public archive digests and the ordered historical neighbor indices. The independent Python implementation receives only answer codes and historical information to reconstruct all selections before using test grades. The accounting script is a later descriptive diagnostic, outside the testing sequence.

To additionally verify normalized inputs from the 100 public HELM v0.3.0 files, use `python3 -B scripts/studies/neighbor/prepare.py .work/helm78 --check`. Missing files are fetched from the pinned [HELM archive](https://storage.googleapis.com/crfm-helm-public/classic/benchmark_output/runs/v0.3.0/entity_matching:dataset=Beer,model=meta_llama-2-70b/scenario_state.json). Keep that cache local. The program checks the SHA-256 of each uncompressed JSON file and every original score, including excluded validation rows. CI uses the compact derived files only. No model access or user inputs are needed.

## Formats

- `panels.json` contains retained validation records [task, component, ten binary scores] and test records [task, component, seven neighbors, twenty responses, reference code]. A neighbor is [validation position, answer code]. A response is [answer code, exact match, archived token count]. Only the equality pattern within a single row matters. Codes 0, 1, 2 denote empty, Yes and No. Other codes are row-local. Slots 0–9 are trial zero, 10–14 and 15–19 are the additional two trials for the second cohort.
- `choices.csv` records panel positions in receiver order and lexicographic peer order. The last fields give the local neighbor plurality code and count. Each private decision has twelve matched mixed-source decisions. Do not treat these as independent samples.
- `summary.json` contains component-weighted levels, micro utility, matching F1, descriptive and pre-specified paired intervals, and the decision gates. Missing zero-valued flow counters are zero. `accounting.json` checks the direct-retrieval difference and the sensitivity of the mean to dropping one receiving role. The corresponding model can still contribute peer answers.
- Model names describe historical endpoints. This replay cannot measure online use, monetary costs or runtime benefits. No output is sent to agents.

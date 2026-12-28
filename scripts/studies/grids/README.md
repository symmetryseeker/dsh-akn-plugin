# Executable grid experience

[Study design](../../../docs/study-40-41-plan.md) · [Deletion design](../../../docs/study-42-plan.md) · [Findings](../../../docs/grids-study-40-42.md) · [Data attribution and licenses](./SOURCE.md)

## Run offline

From the repository root use Python 3.12 and Node 24 with assertions enabled. There are no third-party runtime dependencies, credentials or inference calls.

```sh
python -B scripts/studies/grids/blind.py
python -B scripts/studies/grids/ablate.py
python -B scripts/studies/grids/test_grids.py
python -B scripts/studies/grids/grade.py
python -B scripts/studies/grids/removals.py
node scripts/studies/grids/verify.mjs
python -B scripts/studies/grids/figure.py
git diff --exit-code -- scripts/studies/grids assets/grids-40*.svg
```

### Information boundary

- `blind.py` loads only history and visible queries. Each historical family belongs to one of four nodes. The first rule to pass four examples is rechecked on four more. Only rule index and three descriptor fields enter the ranker. The family, source node and verification bit are audit metadata for constructing the arms. The default action returns the input unchanged. Programs are from the local whitelist in `programs.py`. No downloaded code runs.
- `messages.json` gives the complete ordered library and provisional cards. `actions.csv` stores program index and number attempted, separated by a slash. Index −1 means fallback. The compressed trace stores accepted IDs, possible outputs, and one unchecked proposal if needed. The output map contains input fallback even if identity did not pass the demonstrations.
- For offline efficiency the evaluator computes a common acceptance table for the full library. Every budgeted policy stops at the first success in its own prefix, with a counterfactual charge for that prefix. No policy ranks by using this table. `test_grids.py` also runs sequential prefix searches without the table. Attempts are logical program evaluations. No throughput or wall-clock comparison is implied.
- `grade.py` checks the locked action, trace and message digests before reading the separate answer archive. It writes one row per statistical unit in `paired.csv`. For instance, divide S8-P8_units by n to get that unit's V. Average the units within each panel. S is shared, P private, and the number is the program budget. Exact match requires every query grid for the episode to match. Echoed inputs can score if correct.
- `ablate.py` locks additional decisions for the original training tasks and matched deletions. `removals.py` reads keys only for scoring. In `deletion-effects.csv` fractions record exact expectations over the 27 alternatives where applicable. The oracle field in the summary includes only programs passing all demonstrations.
- `verify.mjs` independently implements the transmitted operations and additional fixed operations needed in checked prefixes. It replays historical card validation, the two main 8-program searches and selected controls before reading any test answers. It independently checks 800 unit-level utility totals and the six deletion contrasts. It relies on the Python discovery list and does not separately enumerate all 275 operations or reproduce the Monte Carlo p-values.

### Immutable references

The [original blind decisions](https://github.com/symmetryseeker/aen/tree/8dc3cda/scripts/studies/grids) and [deletion decisions](https://github.com/symmetryseeker/aen/tree/9efdd92/scripts/studies/grids) precede the corresponding grading commits. Regenerating a local lock proves consistency only when compared to these published records.

## Optional public archive rebuild

```sh
python -B scripts/studies/grids/pack.py
python -B scripts/studies/grids/original.py
git diff --exit-code -- scripts/studies/grids
```

These fetch missing ZIP archives into the ignored .work/study40 directory and verify pinned SHA-256 values before parsing JSON in memory. No external scripts are imported. The raw upstream archive hash and the decompressed output digests are distinct. The packer retains a compressed file if its decompressed bytes match, so different compression headers do not cause a content change.

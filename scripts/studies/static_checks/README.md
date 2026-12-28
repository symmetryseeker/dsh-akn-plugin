# Historical checks on local candidate sets

[Study 37](../../../docs/study-37-plan.md) · [Study 38](../../../docs/study-38-plan.md) · [Study 39](../../../docs/study-39-plan.md) · [Results](../../../docs/checks-study-37-39.md)

## Offline reproduction

From the repository root, use Python 3.12 with assertions enabled and Node 24. No additional packages, model calls, untrusted code execution or network access are needed.

```sh
python -B scripts/studies/static_checks/test_replay.py
python -B scripts/studies/static_checks/replay.py
python -B scripts/studies/static_checks/frontier.py
python -B scripts/studies/static_checks/filtering.py
node scripts/studies/static_checks/check.mjs
node scripts/studies/static_checks/verify_filter.mjs
python -B scripts/studies/static_checks/figure.py
git diff --exit-code -- scripts/studies/static_checks assets/checks-37*.svg
```

The scripts read model indices in [source.json](./source.json). Each ID and model has a row in three tables.

- `checks.csv` stores the day, provider site, difficulty, first retained and central indices, a structural support bit, and parser and interface counts. Candidate indices start at zero.
- `flags.csv` records ten one-byte feature vectors as a single hexadecimal string. The low bit is the first predicate in the study 39 plan. Only this experiment needs those flags.
- `verdicts.csv` holds the ten Boolean judge results in archive order. Historical packet training receives only the earlier portion. No static predicate takes verdicts as inputs.

The daily table is indexed by date and contains integer counts across the 16 rotations, 16 models and all questions on that date. Normalize each day separately before averaging. The summary carries packets and decisions for study 37. The frontier contains distributions of default correctness and total passing candidates, in units per thousand, and a hypothetical sensitivity grid. The filtering report stores the second set of history packets, policies, coupled contrasts and marginal refusal rates. A negative break-even price means even free checks fall short of the chosen target.

Node rebuilds both sets of choices using independently implemented scoring from the same frozen feature tables. It checks all per-day counts, primary net utility and gate packets. It verifies both oracle decompositions, independently enumerates hypergeometric prefixes for 120 sensitivity rows, explicitly tallies same-question preference pairs and sums over the possible joint selected indices. The Node replay does not parse candidate programs or independently compute significance. The Python tests cover ties, empty sources, time separation, held-out label flips, verifier limits and small-order enumeration.

## Source and optional reconstruction

Credit to Naman Jain and colleagues for [LiveCodeBench](https://livecodebench.github.io/). See the [official samples space](https://huggingface.co/spaces/livecodebench/code_generation_samples/tree/79837278b7c58c64a17c90936207db25f977f414) and its [display logic](https://huggingface.co/spaces/livecodebench/code_generation_samples/blob/79837278b7c58c64a17c90936207db25f977f414/app.py). These derived tables store checks, identifiers and pass bits. No generated source, full prompts, test inputs or judge messages are redistributed. Source revision and both SHA-256 hashes are pinned. Alignment follows the upstream position convention. The evaluator and tests are taken as archived and have not been rerun.

For the optional reconstruction use the reference parser CPython 3.12.0. The public JSON archives total approximately 286 MB. Keep downloaded files under the ignored .work directory. Running the following commands requires network access for missing archives. Static extraction uses ast.parse with a size cap. Use an isolated resource-limited environment when parsing external source files.

```sh
python -B scripts/studies/static_checks/fetch.py
python -B scripts/studies/static_checks/pack.py
python -B scripts/studies/static_checks/features.py
git diff --exit-code -- scripts/studies/static_checks
```

The second parser pass checks all 14,080 existing feature rows before writing the additional predicates. Optional `python -B scripts/studies/static_checks/overlap.py` checks normalized substring overlap with the study 32 PACE source prompts. This needs [the original CSV](https://huggingface.co/datasets/Newbeing/PACE-LLMRouterBench/resolve/274ce7b1466eee99e239ea948e3e6bf1d39ef468/data/ood_test_perf.csv) at `.work/study32/ood_test_perf.csv`, verified against its digest. It checks the source prompt pool, before the study 32 deduplication pass.

## MIT notice for the upstream samples space

Copyright (c) LiveCodeBench contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

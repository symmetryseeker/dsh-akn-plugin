# Study 70 · Probe allocation on Natural Questions

[Registered design](../../../docs/study-70-plan.md) · [Report](../../../docs/frontier-study-70.md) · [Source manifest](./inputs.json)

From the repository root with Node 24, locked dependencies and Python 3.10 or later, run

```sh
pnpm build
node --test test/probe-frontier.test.mjs
node scripts/studies/frontier/run.mjs --check
python -B scripts/studies/frontier/audit.py
python -B scripts/studies/frontier/mechanism.py
python -B scripts/studies/frontier/figure.py
git diff --exit-code -- assets/frontier-70*.svg
```

These steps use archived grades and require no inference. The Node runner rebuilds source choices and uses the TypeScript allocator to process delayed receipts. The Python audit independently reconstructs the sequence from complete reward histories, verifies per-tick bounds and rankings, then scores the decisions. Keep Python assertions enabled. The additional mechanism check explains the registered contrast through the exact weights of changed choices. It is descriptive.

## Data layout

- [panels.json](./panels.json) groups aligned instances by stratum, phase and cluster. Each item holds two views in order, closed book and supplied long answer. A view contains five archived token F1 scores in millionths and a bit mask for whitespace-only predictions. Bit zero refers to the first model in the manifest. No prompt or generated text is included.
- [sources.json](./sources.json) ranks models by fit grades. Each receiver's peer excludes itself. The anchor may use both fit and initial admission grades. Slots are zero-based.
- [ticks.csv](./ticks.csv) has one row per stream cluster and allocator. Read masks as five characters in manifest order. Counts and distances are separated by vertical bars. Probe and source identify a scheduled pair. Delivery gives the original tick, including zero, when a delayed reward arrives. Two pending pairs per method remain billed.
- [choices.csv](./choices.csv) lists the selected slot for each scoring cluster, receiver and arm. Every fourth stream cluster starting at zero is held out for probes. Each remaining cluster is scored once, with the same choices for every item inside.
- [groups.csv](./groups.csv) sums item counts, integer F1 millionths, improvements, regressions, gross utility, fees and net utility per scoring cluster, receiver and arm. Blank contributions cover pairs with at least one empty prediction. The remaining pairs contribute to valid_delta.
- [summary.json](./summary.json) contains totals, means, probe logs, conditional intervals and the fixed testing sequence. Macro means weight strata equally, then clusters, questions and receivers equally within their parents. Micro means weight the 2,615 question and receiver positions equally. The unit for uncertainty is the scored cluster.

## Optional source verification

Run `python -B scripts/studies/frontier/prepare.py .work/helm70 --check` to verify the public release index, 20 archive files, cross-model and cross-view alignment, grouping and scores. Missing files are fetched only from the registered Stanford public archive URLs. An offline cache can supply `runs_to_run_suites.json` and `{mode}-{slot}-{filename}` where mode is closedbook or openbook_longans, slot is 0 through 4 and filename is instances.json or display_predictions.json. The release index points to different original run versions. The manifest pins each object separately. CI verifies the packaged replay without downloading original questions.

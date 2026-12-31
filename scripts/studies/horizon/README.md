# Study 71 · Multi-step probe allocation on WMT14

[Registered plan](../../../docs/study-71-plan.md) · [Results](../../../docs/horizon-study-71.md) · [Source digests](./inputs.json)

## Offline replay

With Node 24, the repository's locked dependencies and Python 3.10 or later, run from the repository root with Python assertions enabled.

```sh
pnpm build
node --test test/probe-horizon.test.mjs
node scripts/studies/horizon/run.mjs --check
python -B scripts/studies/horizon/audit.py
python -B scripts/studies/horizon/figure.py
git diff --exit-code -- assets/horizon-71*.svg
```

The Node runner feeds one delayed document-level receipt to a single directed pair. Each language has its own isolated history but shares the global clock. A missing language at a tick has zero size. [reconstruct.py](./reconstruct.py) independently enumerates every fit window without using the multi-step reachability shortcut. It checks all masks, commitments, priorities, charges and choices before [audit.py](./audit.py) reads the evaluation scores. CI uses only anonymous numeric panels.

- [inputs.json](./inputs.json) binds the model slots, original objects, ordered partitions, document sizes and registered code. The common clock sorts the union of stream keys. Every fourth tick starting at zero is reserved for probes across all languages.
- [panels.json](./panels.json) stores each group digest and five columns. A column holds sentence chrF2 scores in millionths of the unit interval, 28 corpus counts and the number of empty predictions. The counts are 6 triples of hypothesis, reference and matched character n-grams, followed by hypothesis and reference token lengths, 4 matched and 4 total word n-gram counts. No raw article or generated translation is included.
- [sources.json](./sources.json) records fit ranks, fixed peer slots and the fit-plus-gate anchor. [ticks.csv](./ticks.csv) uses five-character masks. Owner −1 skips an opportunity, h=0 with a nonnegative owner continues a commitment, and returned refers to the original tick. Priority is in millionths. Spent counts sentence pairs before pricing.
- [choices.csv](./choices.csv) maps each scored language, time and receiver to the slot selected by each policy. [groups.csv](./groups.csv) records sums before fees. Divide scaled by 2,000 for total gross utility and divide score by 10,000 times n for mean sentence chrF2 on the 100-point scale.
- [summary.json](./summary.json) includes all intervals, risks, language breakdowns and event logs. Net is the mean across 245 joint document groups. Micro weights all receiver and sentence positions equally. Corpus scores first aggregate n-gram statistics inside each of 25 receiver and language combinations and then average those scores equally. Per-language utility charges only that direction's probes. The full document analysis evenly spreads each receiver's total fees over its 1,499 positions.

## Optional verification from original public files

Use a separate Python environment with `sacrebleu==2.5.1`. The first command downloads only missing registered objects, verifies digests, aligns test records against [WMT14](https://www.statmt.org/wmt14/translation-task.html) and regenerates the panel in memory. The second reconstructs the selected translations and checks all 250 pairs of corpus scores against direct SacreBLEU calls on the original responses. The raw cache stays outside version control.

```sh
python -B scripts/studies/horizon/prepare.py .work/helm71 --check
python -B scripts/studies/horizon/check_metrics.py .work/helm71
```

A prepopulated cache needs `runs_to_run_suites.json`, `test-full.tgz` and `{language}-{slot}-{filename}` for cs, de, fr, hi, ru, slots 0–4, and filenames instances.json and display_predictions.json. No API keys or model inference are involved.

```text
chrF2  nrefs:1|case:mixed|eff:yes|nc:6|nw:0|space:no|version:2.5.1
BLEU   nrefs:1|case:mixed|eff:no|tok:13a|smooth:exp|version:2.5.1
```

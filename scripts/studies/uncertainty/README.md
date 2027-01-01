# Reproduce study 86

[Locked analysis](https://github.com/symmetryseeker/dsh-akn-plugin/blob/08d7115cba4a9aa053f5090db7808a0706937d8b/docs/study-86-plan.md) · [Report](../../../docs/uncertainty-study-86.md)

From the repository root after installing the locked dependencies, use Node 24 and Python 3.10 or newer. These checks use the committed marginal counts. They need no network or model endpoint.

```sh
node --test test/uncertainty-review.test.mjs
node scripts/studies/uncertainty/run.mjs --check
python -B scripts/studies/uncertainty/audit.py
python -B scripts/studies/uncertainty/figure.py
git diff --exit-code -- assets/uncertainty-86.svg
```

To verify the counts from upstream with network access, download only the pinned manifest and 336 small summary files. After the first pass the same command rechecks the cached bytes offline.

```sh
python -B scripts/studies/uncertainty/extract.py .work/86/lab --check
```

Source credit goes to [Agent Interaction Lab](https://github.com/SummerAnn/agent-interaction-lab/tree/0059d4fede024aa600f666a31e38347dc01fc7a4). Each row of [counts.csv](./counts.csv) links by summary SHA-256 to a unique entry in the [source manifest](https://github.com/SummerAnn/agent-interaction-lab/blob/0059d4fede024aa600f666a31e38347dc01fc7a4/paper/rebuttal_run_manifest.json). The CSV contains derived counts for ten neutral participants and the reported token use of the entire run. Order is a matched speaking schedule within one topic, model and fixed stance. We do not align individual respondents. The program checks the repeated sources against the reported neutral endorsement rate. See [the original metrics](https://github.com/SummerAnn/agent-interaction-lab/blob/0059d4fede024aa600f666a31e38347dc01fc7a4/rebuttal_harness/src/metrics/compute.ts#L30-L56) and [fixed source logic](https://github.com/SummerAnn/agent-interaction-lab/blob/0059d4fede024aa600f666a31e38347dc01fc7a4/rebuttal_harness/src/engine/backends/memoryMode.ts#L698-L705).

The JS replay calls [ABS](../../../packages/evaluation/src/uncertainty.ts). The Python audit independently checks the normalized CSV digest, the [published marginal counts](https://github.com/SummerAnn/agent-interaction-lab/blob/0059d4fede024aa600f666a31e38347dc01fc7a4/paper/appendix_results.tex#L1690-L1716), order differences, feasible transition counts, both arms' expected outcomes and all common accuracy grids. PANDAS has no accuracy field. Values under hypothetical are conditional expectations, with no new calls and no evidence of actual reviewer quality. Drop --check only to rebuild a derived file.

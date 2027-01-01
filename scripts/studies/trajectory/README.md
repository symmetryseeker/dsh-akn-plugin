# Study 95 · Four-trial exchange on archived tool trajectories

[Preregistered protocol](https://github.com/symmetryseeker/dsh-akn-plugin/blob/af656bfc65da51d5730e0aa091a922db754a71c1/docs/study-95-plan.md) · [Source digests](./sources.json) · [Choice lock](./lock.json) · [Local ranker](../../../packages/client/src/trajectory-window.ts)

This is a historical selection experiment. Each window contains four complete simulations. It does not model rewinding a real conversation or the effect of intervening halfway through one.

## Rebuild from the original publication

Use Node 24, the locked pnpm dependencies and Python 3.12. Only the independent scoring check needs NumPy and SciPy. Run from the repository root with a scratch directory under .work. Only Git retrieval requires network access.

```sh
git clone --filter=blob:none --no-checkout https://github.com/sierra-research/tau2-bench.git .work/95/public
python -B scripts/studies/trajectory/extract.py .work/95/public .work/95
pnpm build
node --test test/trajectory-window.test.mjs
python -B scripts/studies/trajectory/archive.py .work/95
node scripts/studies/trajectory/route.mjs .work/95
python -B scripts/studies/trajectory/verify.py .work/95
```

The [official archive](https://github.com/sierra-research/tau2-bench/tree/9826b62bc1ef4d00e70339c0d84a083d7e35ec79/data/tau2/results/final) records the paper-era tasks. All model rosters and canonical task definitions must match within each domain. Never commit the extracted files or per-run projections. No dialogue text, individual tool arguments, raw responses or benchmark task IDs are written to the published counts.

[archive.py](./archive.py) uses reward only on the calibration partition in the preparation step. It maps assistant action names and canonical arguments to opaque, within-task IDs. The ranker receives no tool results other than assistant error flags, no message text, reference action, final state, per-session cost or test reward. The host must authorize inputs and guarantee the calibration split.

For each task, [route.mjs](./route.mjs) emits [domain, delegate, private choices, panels]. Each of three receivers has 96 panels in lexicographic order of two local trials and one trial per other model. Each choice is [D, R, F, novel], with indices into the source-major, trial-minor list. Inputs and choices are compact UTF-8 JSON with a final LF. The initial run used `--freeze` to create a missing lock. The default checks the published lock. [verify.py](./verify.py) independently recomputes all choices with exact rational rounding.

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

## Verify the outcomes

Pass a separate copy of the public lock to the scoring step. These commands assume the publication commit is available locally.

```sh
python -c "from pathlib import Path; import subprocess; Path('.work/95/public-lock.json').write_bytes(subprocess.check_output(['git','show','8922ae44cf1b57a0037d9826b72772292421c3f7:scripts/studies/trajectory/lock.json']))"
python -B scripts/studies/trajectory/grade.py .work/95 --check
python -B scripts/studies/trajectory/crosscheck.py .work/95
```

The expected 115 retail tasks in the paper correspond to 114 in all three files. The complete matched archive includes 278 tasks, with 68 calibration and 210 evaluation tasks. All 3,336 simulations are accounted for. The reward is one only when the original run received exactly one. No original evaluator or simulated assistant is rerun.

## CI verification without the archives

```sh
python -B scripts/studies/trajectory/score.py --check
python -B scripts/studies/trajectory/budget.py
python -B scripts/studies/trajectory/figure.py
git diff --exit-code -- assets/trajectory-95.svg
```

[tasks.csv](./tasks.csv) stores one anonymous group of three receiver rows per held-out task, sorted by counts within domain. Block identifies the three paired directions, not the source task ID or order. Receiver indices 0, 1 and 2 denote Claude 3.7 Sonnet, GPT-4.1 and o4-mini. runsOK counts original successful trials of four. D, P, R, F, B are selected successes out of 96 combinations per direction. D uses history and all four mixed candidates, P four private attempts, R the same mixed observations with only local candidates eligible, F the same mixed pool without history, B four attempts from the historical domain leader. Gain and Loss are paired transitions of D against each control. Peer counts peer selections. Novel counts the subset with a new assistant action. Novel gains and losses are against R.

[resources.json](./resources.json) stores unweighted resource totals for all four test trials per source and domain. [budget.py](./budget.py) checks exposure multiplicities by enumeration. [summary.json](./summary.json) contains the predeclared network and individual tests and descriptive breakdowns. The 60,480 windows are averaged before inference. [Report and limitations](../../../docs/trajectory-study-95.md).

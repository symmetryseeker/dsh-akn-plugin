# Study 99 · Paired repair evidence in a six-step search tree

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/16edac4ac7538a2956ebdee2c8233b0284896705/docs/study-99-plan.md) · [Prior commitment](https://github.com/symmetryseeker/dsh-akn-plugin/blob/7f82b823645d6272bedaf678734591323e73ab96/scripts/studies/repair/lock.json) · [Report](../../../docs/repair-study-99.md)

The replay uses the same public development instances studied earlier. There are 82 calibration tasks and 160 evaluation tasks, each with four dispatch rules. No new external model calls or delivery. All commands run at repository root using Node 24, pnpm with locked dependencies and Python 3.12 without optimization. Only the last cross-check uses NumPy and SciPy.

## Replay the registered comparisons offline

~~~sh
pnpm build
node --test test/schedule-audit.test.mjs test/schedule-repair.test.mjs
node scripts/studies/repair/repeat.mjs
python -B scripts/studies/repair/score.py --check
python -B scripts/studies/repair/figure.py
python -B scripts/studies/repair/crosscheck.py
~~~

[repeat.mjs](./repeat.mjs) reruns the published client on the frozen projected states. [score.py](./score.py) invokes the independent [audit.py](./audit.py) to reconstruct each memory intake, branch and incumbent before computing paired contrasts. [crosscheck.py](./crosscheck.py) enumerates all 64 binary strings per receiver and checks confidence intervals, directional tests and path ceilings.

- calibration.json contains the eligible matched four-source observations grouped by task. Each card includes the two feature vectors and the original durations for the parent, first child and second child. The step and history rank are zero-based. Matched positions depend on all four sources having two options.
- forest.json contains four binary trees per evaluation task, ordered MWKR, MOPNR, SPT and ECT. The root is index 1. Children of i are 2i and 2i+1. Each record starts with the forecast completion time and an indicator that the queues differ from all 16 original plans. Each child contributes a machine number, the zero-based position of the first job in the swap and six features. Inactive positions are null. The novelty bit is for diagnostics only.
- choices.json follows the same task and receiver order. Paths are in D, P, F, A, G order. B uses G from receiver zero. I uses the same receiver's initial plan. A zero bit selects the first option. Each recorded best index is selected by forecast, never by the final outcome. Counts track checked edits, contributing memory entries and contributions from other sources.
- actual.json holds original-duration completion times in the same tree layout. It was produced after the public choice commitment. [summary.json](./summary.json) reports every contrast, family and receiver including adverse outcomes.

## Rebuild all drafts and scores from public inputs

Follow the [study 97 source acquisition steps](../dispatching/README.md) to place the eight classical directories from SchedulingLab commit 729a14c47a1cbe6aacbd2d75bdee069e566cbd95 in .work/97/files. [Upstream terms](https://github.com/SchedulingLab/jsp-instances/blob/729a14c47a1cbe6aacbd2d75bdee069e566cbd95/LICENSE). Reuse an existing verified checkout if present. The curl command retrieves the prior commitment and may be replaced with a locally archived copy of that exact public file.

~~~sh
python -B scripts/studies/repair/dataset.py .work/97 .work/99
node scripts/studies/repair/build.mjs .work/99
python -B scripts/studies/repair/rebuild.py .work/99
curl -fL https://raw.githubusercontent.com/symmetryseeker/dsh-akn-plugin/7f82b823645d6272bedaf678734591323e73ab96/scripts/studies/repair/lock.json -o .work/99/public-lock.json
python -B scripts/studies/repair/grade.py .work/97 .work/99
~~~

The data projection reuses the study 98 bucket rule. The original runs alone used --freeze and --publish with exclusive creation. The replay refuses a digest mismatch. [rebuild.py](./rebuild.py) regenerates all 16 initial proposals per task and reconstructs each branch from scratch using machine queues. [grade.py](./grade.py) verifies the exact input projection and every decision file before loading evaluation outcomes into the simulation. [exact.mjs](./exact.mjs) reconstructs candidate orders and independently validates all 81,280 exact durations with a precedence graph. Enumerating all branches is a diagnostic expense. The individual policies never consult a future node before deciding which move to try, except that G and B explicitly pay for two trials at each of their three stages.

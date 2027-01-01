# Study 100 · Whole-script transfer from a common strong schedule

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/cca90da1738b3f7a6d5b622c3d2add1e3bb441c9/docs/study-100-plan.md) · [Decision lock before grading](https://github.com/symmetryseeker/dsh-akn-plugin/blob/503139496af4a17fdb74cdaa8482709e16296341/scripts/studies/block/lock.json) · [Report](../../../docs/block-study-100.md)

All 160 evaluation tasks are previously used development instances. All arms start from the same MWKR draft. Four histories per task do not count as four observations. No external model, hosted solver or live recommendation is involved.

## Offline replication from the published records

Use Node 24, pnpm with the repository lockfile, and Python 3.12 with assertions enabled at repository root. NumPy and SciPy are required only for crosscheck.py.

~~~sh
pnpm build
node --test test/schedule-block.test.mjs
node scripts/studies/block/repeat.mjs
python -B scripts/studies/block/score.py --check
python -B scripts/studies/block/figure.py
python -B scripts/studies/block/crosscheck.py
~~~

The [client replay](./repeat.mjs) recomputes source exposure and decisions. [score.py](./score.py) calls [audit.py](./audit.py) to independently reconstruct all paths and choices. Its exclusion checks use rational arithmetic on observed integer times. [crosscheck.py](./crosscheck.py) traverses the forest independently, recalculates all contrasts with SciPy and verifies the hindsight limits for pure and mixed scripts.

- cards.json has 82 groups of four historical sources in MWKR, MOPNR, SPT and ECT order. Each card has a revision scope, rank, task, source, eight integer features, initial cost, three early costs and 27 complete-script costs. Outcomes use the forecast-selected incumbent, graded with original durations.
- A, I and R mean adjacent swap, boundary insertion and joint resequencing. Script indices 0 through 26 encode three phases in base three with A, I, R as ordered digits. Each phase has six moves. Index 27 denotes the separate greedy search.
- forest.json gives the initial features, projected states and returned state indices for each evaluation task. State zero is the common draft. Each row contains the parent, mode, forecast time, status (applied 1, empty 0, cycle −1), candidate count and machine edits. States 1 through 234 store all script prefixes once, followed by 18 greedy trials.
- choices.json lists the indices for D, P, F, C, A, I, R and G, followed by the matched mixed and private card ranks. For receiver r, mixed rank k uses source (k+r) modulo four. F uses the whole mixed pool. C takes the same subset as D, then repeats its best short-term operation.
- actual.json was attached after publication of the lock. It contains historical resource totals and, per task, four raw initial times and 28 returned times. [summary.json](./summary.json) reports all arms, task families, receiver histories, safety outcomes and costs. The greedy return index counts trial slots in the order A, I, R within each round.

## Full graph and label reconstruction

Follow [study 97](../dispatching/README.md) to obtain only the eight classical folders from [SchedulingLab](https://github.com/SchedulingLab/jsp-instances/tree/729a14c47a1cbe6aacbd2d75bdee069e566cbd95) under .work/97/files. The data fetch and the commitment download are the only network steps after dependency installation. An archived copy of the original published lock works offline.

~~~sh
python -B scripts/studies/repair/dataset.py .work/97 .work/100
node scripts/studies/block/build.mjs .work/100
python -B scripts/studies/block/reconstruct.py .work/100
curl -fL https://raw.githubusercontent.com/symmetryseeker/dsh-akn-plugin/503139496af4a17fdb74cdaa8482709e16296341/scripts/studies/block/lock.json -o .work/100/public-lock.json
python -B scripts/studies/block/grade.py .work/97 .work/100
~~~

The study 99 input projection exports exact times only for the historical tasks. The builder writes full per-machine edits under the ignored scratch directory and verifies all six digests. Do not use the original creation-only --freeze or --publish flags on replay. [reconstruct.py](./reconstruct.py) checks each starting plan, critical chain, insertion, ranking and resulting queue independently. [grade.py](./grade.py) checks the public decision commitment and the data projection before evaluating actual outcomes. [exact.mjs](./exact.mjs) reconstructs returned plans from the recorded patches and grades them with an independent precedence graph.

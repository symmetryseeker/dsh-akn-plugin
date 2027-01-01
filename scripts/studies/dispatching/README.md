# Study 97 · Exchange of independently checked dispatch plans

[Original registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/386a4dc33cd3804f859fea404a5a2a96a8e3c377/docs/study-97-plan.md) · [Correction before generation](https://github.com/symmetryseeker/dsh-akn-plugin/blob/da209ac32cfa2d5597f39936f0641f9383d2a50a/docs/study-97-plan.md) · [Source commitment](./source.json) · [Decisions](./lock.json)

The receiver reconstructs a job-shop precedence graph from a peer's machine queues. It uses bucketed processing times and checks for missing operations, duplicated jobs, invalid scope and cycles. The original durations are withheld during test selection. This is a custom information restriction on public data. It is not a standard full-information leaderboard submission. No external agents or industrial equipment are connected.

## Rebuild the decision lock

Use Node 24, the repository's pnpm lockfile and Python 3.12. Acquire the [MIT-licensed benchmark collection](https://github.com/SchedulingLab/jsp-instances/blob/729a14c47a1cbe6aacbd2d75bdee069e566cbd95/LICENSE) under an ignored scratch path. Git retrieval is the only network step.

```sh
git clone --no-checkout --filter=blob:limit=11000 https://github.com/SchedulingLab/jsp-instances.git .work/97/files
git -C .work/97/files -c core.autocrlf=false restore --source 729a14c47a1cbe6aacbd2d75bdee069e566cbd95 --worktree -- abz ft la orb swv yn dmu ta LICENSE
pnpm build
node --test test/schedule-audit.test.mjs
python -B scripts/studies/dispatching/project.py .work/97
node scripts/studies/dispatching/route.mjs .work/97
python -B scripts/studies/dispatching/verify.py .work/97
```

The manifest hashes the ordered lines "relative-path space SHA256 LF" after normalizing CRLF to LF. In each of the eight directories in project.py file order is lexical. [project.py](./project.py) emits the visible shop matrices and exact times only for history. [route.mjs](./route.mjs) uses the [local auditor](../../../packages/client/src/schedule-audit.ts) and commits to all machine orders, calibration and choices as compact UTF-8 JSON ending in LF. Only the initial publication used --freeze on a missing lock. [verify.py](./verify.py) independently regenerates proposals, checks queue dependencies without the graph scorer and reconstructs each decision.

Plan IDs are four times the zero-based rule index plus the attempt. Rules in order are MWKR, MOPNR, SPT and ECT. A test row in choices.json is indexed by receiver then rotation. Its six selected plan IDs correspond to D, P, N, F, M, B. D uses two peers chosen from nearby history. P uses all local attempts. N filters unfamiliar machine adjacencies from D. F uses fixed peer pairs. M uses one offer per rule. B delegates four attempts to the history leader. Cached orders are reused across comparisons without giving any review access to additional choices.

## Grade the frozen choices

The scoring step requires an independent copy of the public lock. NumPy and SciPy are needed for crosscheck.py.

```sh
python -c "from pathlib import Path; import subprocess; Path('.work/97/public-lock.json').write_bytes(subprocess.check_output(['git','show','0a18c22f41ee4481615f5e6f06cff0198389f08a:scripts/studies/dispatching/lock.json']))"
python -B scripts/studies/dispatching/grade.py .work/97 --check
python -B scripts/studies/dispatching/crosscheck.py .work/97
```

[grade.py](./grade.py) replays each fixed set of machine queues with exact durations. [exact.mjs](./exact.mjs) uses the independent graph-based method. The cross-check compares all makespans and recalculates the seven paired t tests and confidence intervals.

## Offline CI using published derived records

```sh
python -B scripts/studies/dispatching/audit.py
python -B scripts/studies/dispatching/score.py --check
python -B scripts/studies/dispatching/figure.py
git diff --exit-code -- assets/dispatching-97.svg
```

[calibration.json](./calibration.json) and [choices.json](./choices.json) reproduce the pre-score commitments. [actual.json](./actual.json) records the 16 original-duration makespans for each test instance in choice order. [windows.csv](./windows.csv) links six selected plan IDs and their makespans for each of the 16 windows per instance. [audit.py](./audit.py) checks history selection, window membership and score linkage. Exact adjacency validation and regeneration require original inputs. [summary.json](./summary.json) contains all seven primary tests, receiver and family breakdowns and workload counts. See the [report](../../../docs/dispatching-study-97.md) for scope and limitations.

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

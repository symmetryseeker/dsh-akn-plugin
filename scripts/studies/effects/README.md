# Study 96 · Ordered operations in candidate review

[Registered development design](https://github.com/symmetryseeker/dsh-akn-plugin/blob/c398d768de2468fcb929666ff20195e498a9c7fc/docs/study-96-plan.md) · [Historical commitment](./lock.json) · [Strict local audit](../../../packages/client/src/evidence-challenge.ts) · [Comparison of operations](../../../packages/client/src/action-effects.ts)

This is a development replay of already analyzed data. The other model is a proxy for agreement. It participated in ranking and shares a simulator. It cannot provide the independent evidence required by the local audit. No code here executes any of the archived tool calls.

## Decisions before scoring

Follow the [study 95 instructions](../trajectory/README.md) through verify.py using .work/95 with the original Git checkout. Use a clone that includes the public release commit, or fetch that revision into the same checkout. Use Python 3.12, Node 24 and the locked pnpm dependencies. Extract four source files as data with byte-preserving Git reads. Do not import them.

```sh
python -B scripts/studies/effects/catalog_source.py .work/95/public .work/96
pnpm build
node --test test/directory.test.mjs
python -B scripts/studies/effects/project.py .work/95 .work/96
node scripts/studies/effects/route.mjs .work/95 .work/96
python -B scripts/studies/effects/check_routes.py .work/95 .work/96
```

[project.py](./project.py) verifies public Git object IDs and uses Python syntax trees to read the declared assistant tools. READ and calculate are excluded from the ordered list of consequential operations. WRITE and transfer_to_human_agents are retained. Tools outside this catalog make the entire assistant plan unknown. The output contains task-local hashes of complete invocations, only for offline comparison. It checks that the projected distinct actions reproduce study 95. Keep all scratch files local.

[route.mjs](./route.mjs) uses the client comparator. Each entry of routes.json is [N,S,T,group] in study 95 order, with N rejecting any novel invocation, S requiring equal known operations and T additionally accepting fully matched changes from the other normally terminated peer without explicit assistant tool errors. Groups are 0 local, 1 unknown, 2 unchanged, 3 changed without a match, 4 changed with a match. Choices refer to archived indices. JSON commitments use compact UTF-8 with final LF. The original run used --freeze once on missing files. The default compares to the lock. [check_routes.py](./check_routes.py) reconstructs witnesses by explicit Cartesian enumeration.

## Reproduce archival scoring

The new selection lock must be available in the local AEN Git history. SciPy and NumPy are needed for the independent cross-check only.

```sh
python -c "from pathlib import Path; import subprocess; Path('.work/96/public-lock.json').write_bytes(subprocess.check_output(['git','show','567cb5f67e4208d7a8ae45eec106b1c3f85a5680:scripts/studies/effects/lock.json']))"
python -B scripts/studies/effects/join_counts.py .work/95 .work/96 --check
python -B scripts/studies/effects/crosscheck.py .work/95 .work/96
```

[tasks.csv](./tasks.csv) contains three anonymized rows for each of 210 tasks, in domain and count order. A block keeps the three receiver directions together. Each direction has 96 windows. rOK is the number of successful local selections R. The group columns count mutually exclusive windows, group Gain and Loss count D transitions against R within each group. Arm Gain and Loss are also against R. D, R, P, B are the same shared, restricted, private and delegated choices as in study 95. No original user messages, arguments or task identifiers are published.

## Offline CI without the archives

```sh
node --test test/review-frontier.test.mjs
python -B scripts/studies/effects/score.py --check
node scripts/studies/effects/audit.mjs --check
python -B scripts/studies/effects/figure.py
git diff --exit-code -- assets/effects-96.svg
```

The [summary](./summary.json) includes six descriptive paired contrasts against the same local reference. [Frontiers](./frontiers.json) are exact arithmetic on those transitions with zero incremental cost. A nonpositive upper bound leaves no positive admissible ratio. The [report](../../../docs/effects-study-96.md) explains the external-validity limits, assumptions and the separate SQLite-backed local review.

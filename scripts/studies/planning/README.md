# Study 65 · binary review timing

[Registered design](../../../docs/study-65-plan.md) · [Report](../../../docs/planning-study-65.md)

Use Node 24, the locked pnpm dependencies and Python 3.10+ from the repository root. The archive is local. No endpoint, model, private traces or credentials are needed.

```sh
pnpm build
node --test test/binary-review.test.mjs
node scripts/studies/planning/bench.mjs --verify
node scripts/studies/planning/bench.mjs --check
python -B scripts/studies/planning/audit.py
python -B scripts/studies/planning/figure.py
```

The verification pass checks normalized source and input digests. The check pass replays every cell once without timing, matches every batch and output to the frozen [WinoGrande traces](../waves/traces.csv), then checks every saved block's counts and trace digest. Python independently reconstructs the fetches, validates the design, and recomputes all reported statistics. The saved wall clock and CPU observations are empirical inputs. CI cannot authenticate a physical clock by replaying it.

For a separate timing replication, use a fresh checkout of the [registration commit](https://github.com/symmetryseeker/dsh-akn-plugin/commit/c6b41bde3f71cd796533be24689169dbcec64d55), install the locked dependencies and build. Run `node scripts/studies/planning/bench.mjs --measure` once. Copy the current `audit.py` into that checkout's planning directory and run it with `--write` to produce a separate summary. Both writers require a fresh output path. Keep replications separate from the registered run.

Each block in [timings.json](./timings.json) is a fresh Node process. Each row stores one complete sweep. Wall time is in nanoseconds. CPU user and system time are in microseconds. [summary.json](./summary.json) uses [minimum, median, maximum] for each range. Saved percentages are paired within process. In the break-even table, the required incremental cost per missing row in microseconds equals the listed intercept plus the slope times the incremental cost per query in microseconds. A negative intercept favors C at zero added cost.

# Study 101 · Peer-discovered scheduling rules

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/a71ca2c0cf69e75bd71d49fe47cc5318d7ed78ca/docs/study-101-plan.md) · [Allocation lock before grading](https://github.com/symmetryseeker/dsh-akn-plugin/blob/30c654da7f41c8671482ca289a372ba8e2c8a226/scripts/studies/skills/lock.json) · [Report](../../../docs/skills-study-101.md)

This offline study uses four deterministic rule selectors with disjoint discovery histories, one shared executor and 160 previously used development instances. No external model calls or live recommendations occur. Each paired observation averages four receivers on **one** task. The registered tests ask whether mean improvement exceeds 1% with a Bonferroni correction across five comparisons.

## Replay the published decisions and scores

From the repository root, use Node 24, pnpm with the repository lockfile and Python 3.12 with assertions enabled. Only the last command requires NumPy and SciPy.

~~~sh
pnpm install --frozen-lockfile
pnpm build
node --test test/priority-library.test.mjs
node scripts/studies/skills/repeat.mjs
python -B scripts/studies/skills/score.py --check
python -B scripts/studies/skills/figure.py
python -B scripts/studies/skills/crosscheck.py
~~~

[repeat.mjs](./repeat.mjs) repeats the original discovery records through two relays and checks that all libraries, allocations and forecast choices are unchanged. [score.py](./score.py) runs a separate [centralized reconstruction](./audit.py) before checking [summary.json](./summary.json). [crosscheck.py](./crosscheck.py) independently recomputes realized contrasts, grouped means, paired tests and the fifteen bounds across three libraries and five comparators.

- [discovery.json](./discovery.json) records 324 initial makespans per historical task. Rule 0 is MWKR. IDs 1 through 323 follow the finite coefficient table in [engine.py](./engine.py). Each source keeps its six best rules across its own 16 tasks. [catalog.json](./catalog.json) binds each entry to the original discovery. A peer contributes only a rule missing from the receiver's six.
- [calibration.json](./calibration.json) has 18 separate tasks with forecast and realized times. Each plan retains its earliest best forecast over the initial queue and 18 joint repair attempts. A menu always includes 0. Forecast ties favor smaller IDs. The calibrator evaluates the returned plan using its realized time relative to 0.
- [choices.json](./choices.json) records features, nearest calibration rows, offers, menus and selections without evaluation outcomes. The inner order for each receiver is D, P, F, H, K, R. D and P choose three of six mixed or private entries respectively using the nearest eight calibration tasks. F fixes a triple from the same mixed set using all 18 tasks. H searches all 13 distinct discoveries with the same neighborhood as D. K adds MWKR retries 324 to 326. R uses 0 alone.
- [actual.json](./actual.json) adds realized times after the public allocation lock. The hindsight calculation can change the triple only. It must keep 0 and still return the forecast winner. These limits describe this finite library and decision rule on the observed tasks.

## Rebuild from public instances

Follow [study 97](../dispatching/README.md) to place only the eight classical folders from [SchedulingLab](https://github.com/SchedulingLab/jsp-instances/tree/729a14c47a1cbe6aacbd2d75bdee069e566cbd95) under .work/97/files. Once dependencies, the dataset and the public lock are cached, all computation is local. An archived copy of that lock can replace the curl command.

~~~sh
python -B scripts/studies/repair/dataset.py .work/97 .work/101
node scripts/studies/skills/build.mjs .work/101
python -B scripts/studies/skills/replay.py .work/101
curl -fL https://raw.githubusercontent.com/symmetryseeker/dsh-akn-plugin/30c654da7f41c8671482ca289a372ba8e2c8a226/scripts/studies/skills/lock.json -o .work/101/public-lock.json
python -B scripts/studies/skills/grade.py .work/97 .work/101
~~~

The projection includes original durations only for the 82 historical tasks. [build.mjs](./build.mjs) writes scratch records and checks seven digests, including every patch log. [replay.py](./replay.py) recomputes the 20,736 discovery runs, then replays the calibration and evaluation queues independently. [grade.py](./grade.py) checks the public commitment and raw input projection, reconstructs the 2,720 realized costs and calls [exact.mjs](./exact.mjs) for a second graph implementation. Keep the original creation flags `--freeze` and `--publish` off during replication.

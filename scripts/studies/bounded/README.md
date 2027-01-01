# Study 104 · Bounded changes to the receiver's own forecast

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e1b7da1664476150646ea538e34ead0ef880e343/docs/study-104-plan.md) · [Allocation and forecast lock](https://github.com/symmetryseeker/dsh-akn-plugin/blob/8df3fec8431d4a8f91c05b921f0e388f12efd4e9/scripts/studies/bounded/lock.json) · [Report](../../../docs/bounded-study-104.md)

These are new series from three previously used M4 frequencies. The original CSVs were already cached during study 102. All selected IDs and their training duplicates are disjoint from that study. No production agents or external models participated.

## Replay published records offline

Use Node 24, the pnpm lockfile and Python 3.12 with assertions enabled from the repository root. NumPy and SciPy are required only for the independent checks. After dependency installation this path makes no network calls.

~~~sh
pnpm install --frozen-lockfile
pnpm build
node --test test/bounded-correction.test.mjs
node scripts/studies/bounded/route.mjs
python -B scripts/studies/bounded/analyse.py --check
python -B scripts/studies/bounded/figure.py
python -B scripts/studies/bounded/crosscheck.py
~~~

- The hashes of the two compressed training archives in [lock.json](./lock.json) cover the uncompressed JSON with LF line endings. Each panel is a frequency, scope digest and eight series. Each series has ID, length, anchor action, features, five summed historical losses and four outer records. Each record contains cutoff, private action, descriptor, five improvements against the private action and the inner loss sums at that cutoff. All scores are integer micro-points.
- The [client](../../../packages/client/src/bounded-correction.ts) opens exactly four additional receipts per selective route. [route.mjs](./route.mjs) reverses and duplicates the headers. [audit.py](./audit.py) independently reproduces all allocations with a centralized mirror. Choices follow D, P, H, F order. Each choice stores the proposal, strict-margin indicator and four slots. Slot 4r+j is source r at historical cutoff j.
- D prioritizes agreement on the private action, then distance. P uses all four private records. H takes the nearest four. F uses the latest four in a fixed ring. B keeps the first private forecast. U uses D's proposal without the final projection. Both U and D learn from the same bounded historical improvements. U is an execution ablation only.
- Each scores.json.gz row contains five original losses, five bounded losses and five pairs of counts for coordinates clamped toward the private forecast and coordinates changed relative to it. The paired test compares the mean of eight within-network improvements against 0.10 sMAPE points. Five tests share one Bonferroni family. Per-source and per-frequency results are descriptive.

## Reconstruct the forecasts and then attach test scores

Download [the pinned M4 CSVs](https://github.com/Mcompetitions/M4-methods/tree/6c1067e5a57161249b17289a565178dc7a3fb3ca/Dataset) into .work/102/Train and .work/102/Test with their original filenames for Yearly, Quarterly and Monthly. The first command below also supports an existing cache. The CSV lengths and Git blob IDs are checked against [inputs.json](../forecast/inputs.json). The original protocol, inputs and physical data files for study 102 are unchanged.

~~~sh
python -B scripts/studies/bounded/prepare.py .work/102 .work/104
node scripts/studies/bounded/route.mjs .work/104
python -B scripts/studies/bounded/audit.py .work/104
python -B scripts/studies/bounded/verify.py .work/102 .work/104
curl -fL https://raw.githubusercontent.com/symmetryseeker/dsh-akn-plugin/8df3fec8431d4a8f91c05b921f0e388f12efd4e9/scripts/studies/bounded/lock.json -o .work/104/public-lock.json
python -B scripts/studies/bounded/grade.py .work/102 .work/104
python -B scripts/studies/bounded/verify.py .work/102 .work/104 --scores
python -B scripts/studies/bounded/crosscheck.py
~~~

An archived copy of the public allocation commitment replaces the curl command offline. Do not pass the original creation flags `--freeze` or `--publish`. After freezing, we corrected the Python import search order so verify.py loads this study's grade.py before the older module with the same name. A full clean scratch rebuild matched the original commitments.

The first four steps work without test outcomes. The client projects each signed coordinate with exact integer arithmetic. Python checks all ratios and reconstructs each projection. [verify.py](./verify.py) independently computes nested training forecasts, gains, features and evaluation scores using NumPy with rounding tolerances. [crosscheck.py](./crosscheck.py) reconstructs realized losses from the archives, then checks the paired tests with SciPy, the grouped results and the five hindsight ceilings.

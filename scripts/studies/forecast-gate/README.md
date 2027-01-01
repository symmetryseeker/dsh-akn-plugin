# Study 103 · Forecast risk before receipt access

[Protocol](https://github.com/symmetryseeker/dsh-akn-plugin/blob/d41416cfc950bd015d2b3fa7d21addb9ad84a336/docs/study-103-plan.md) · [Report](../../../docs/forecast-gate-study-103.md) · [Client module](../../../packages/client/src/forecast-gate.ts)

This is a mathematical and functional check using the frozen **training-only predictions** of study 102. No target labels, policy scores or production traffic are needed. A middle-band prediction qualifies for evidence review only. The diagnostic generates no admission certificate.

## Replay from this repository

Use the pnpm lockfile, Node 24 and Python 3.12 with assertions enabled. From the repository root run the following.

~~~sh
pnpm install --frozen-lockfile
pnpm build
node --test test/forecast-gate.test.mjs test/correction-index.test.mjs
python -B scripts/studies/forecast-gate/check.py
node scripts/studies/forecast-gate/capacity.mjs
python -B scripts/studies/forecast-gate/figure.py
~~~

[diameters.json](./diameters.json) lists the public ID and the ceiling of the maximum pairwise mean sMAPE distance in millionths of a percentage point. [summary.json](./summary.json) contains the three prespecified counts and nearest-rank quantiles. Its **necessary** fields are post hoc arithmetic checks. They bound the largest possible gain per group when every excluded case stays private. The count at the cap is the smallest integer that could strictly clear the margin if every eligible case gained the full cap. A group that clears the count can still be infeasible.

## Recompute all 17,080 rows

The first two commands reconstruct the already published study 102 training artifacts. The fetch step uses the public CSV files when they are absent. Existing verified training copies work offline. The last two commands only require predictions.ndjson under the scratch directory and the repository records.

~~~sh
python -B scripts/studies/forecast/fetch.py .work/102 Train
python -B scripts/studies/forecast/prepare.py .work/102
node scripts/studies/forecast-gate/audit.mjs .work/102
python -B scripts/studies/forecast-gate/check.py .work/102
~~~

Both implementations check the SHA-256 digest of the original forecast output before reading its values. Actions 0 through 4 share a positive integer denominator. It cancels in the distance ratio. The last-value comparator at index 5 cannot be selected by a correction route. [audit.mjs](./audit.mjs) retains integer numerators as strings to prevent rounding. [check.py](./check.py) independently uses exact fractions. Do not use the original creation-only --publish flag for a replay.

## Offline gate contract

- Register a ForecastGatePlan before calibration. Bind the task stratum, receiver build, action set, comparator, host, revision and cost schedule in its context digest. Include every independently considered claim in the family size. Timestamps are integer ticks on one host clock.
- A trusted independent host must authenticate the paired calibration records and member-to-cluster mapping, including private fallbacks. Store the measured nonnegative incremental cost and the two losses in the same micro-point unit. One full group of eight is one observation. No records gives a private decision. Incomplete registered evidence is rejected.
- Bind the five local forecasts and features to the current query. Supply fresh plan, ledger and query digests through a separate authority callback. Invalidate it on drift, context changes, authorization changes or withdrawal. Replaying a digest produced from the same untrusted input does not authenticate it.
- The gate opens at most one index. For a private decision the host should provide only local headers. For any mode, supply only listable metadata and check receipt access again in the host reader. A null response is a failed or interrupted request. Do not silently issue a second request to another branch. An admitted nearest-neighbor route may still choose entirely private receipts.

# Study 93 · Can the frozen review schedules clear the registered threshold?

[Design diagnosis and derivation](../../../docs/separation-study-93.md) · [Original design](https://github.com/symmetryseeker/dsh-akn-plugin/blob/23d2cd7ea8fbbe1e7c5492938743e72e99870453/docs/study-92-plan.md) · [Pre-grading commitments](https://github.com/symmetryseeker/dsh-akn-plugin/blob/781c919a9a913b98fe68516ad2f1be9817765f68/scripts/studies/challenge/lock.json)

This is a retrospective diagnostic of the existing D versus Q comparison. Neither the extractor nor either solver consumes ground truth, grades or the earlier scored batch table. No new accuracy test is run. The original family of 16 comparisons remains intact.

## Offline checks

Run at the repository root using Node 24 with locked dependencies and Python 3.12.

```sh
node --test test/batch-separation.test.mjs
node scripts/studies/separation/run.mjs --check
python -B scripts/studies/separation/verify.py
python -B scripts/studies/separation/figure.py
git diff --exit-code -- assets/separation-93.svg
```

To check the source of the aggregates, first follow the [study 92 archive instructions](../challenge/) only through `check_routes.py`. No label export or score calculation is required.

```sh
python -B scripts/studies/separation/extract.py .work/92 --check
```

[extract.py](./extract.py) verifies both archived SHA-256 commitments, batch order, matching budgets, candidate constraints and identical decisions off the symmetric difference. [capacities.csv](./capacities.csv) has 100 rows per receiver in the original order DenseNet, r_low_acc, PreResNet, ResNet. Requests is each arm's budget used, overlap counts jointly selected items, different counts nonidentical answers, and dHeld and qHeld count abstentions only on different answers.

[run.mjs](./run.mjs) uses the [ABS integer sweep](../../../packages/evaluation/src/batch-separation.ts). Schedule capacity is twice requests minus twice overlap. Once answers are frozen, only a different nonempty D response can beat Q. Each batch contributes one signed count. The one-sided critical value at 99 degrees of freedom and alpha 0.05/16 lies between 2.794087 and 2.794088. [verify.py](./verify.py) verifies that interval using a Student tail integral, then checks the extrema by a signed dynamic program retaining the two smallest distinct squared sums at each total. It explicitly allows losses on items where D withheld.

[summary.json](./summary.json) stores the maximum positive squared t statistic as an exact rational, the attaining sum and sum of squares in the relaxation, and the smallest total exceeding each end of the critical bracket under the most favorable admissible variance. A null peak means no positive statistic with nonzero sample variance can exceed the mean margin. An open design can still have very low power. The solver rejects inputs over ten million possible gains in one synchronous call. Do not split the test into independent calls to circumvent this limit.

The diagnostic does not adjust an alpha level, estimate an outcome distribution or grant permission to drop hypotheses. For future designs use a separate development panel to plan the experiment, and preserve all preregistered comparisons on the held-out panel.

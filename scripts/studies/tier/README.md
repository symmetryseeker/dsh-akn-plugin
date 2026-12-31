# Study 76 · Peer limits on CivilComments

[Pre-scoring registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/1d76c6189318b5fa6c557b7ebb72835cb837cbce/docs/study-76-plan.md) · [Study report](../../../docs/tier-study-76.md) · [Source hashes](./inputs.json)

Use Node 24, locked pnpm dependencies and Python 3.10+ with assertions enabled. The standard replay works without internet or model access.

```sh
pnpm build
node --test test/tier-review.test.mjs
node scripts/studies/tier/run.mjs --check
python -B scripts/studies/tier/audit.py
python -B scripts/studies/tier/accounting.py
python -B scripts/studies/tier/barriers.py
python -B scripts/studies/tier/figure.py
git diff --exit-code -- assets/tier-76.svg assets/tier-76-dark.svg
```

For the full archive check, run the following command from the repository root. It downloads and caches 90 public HELM files, including large per-instance statistics files. It validates all uncompressed digests, rebuilds the partitions, compares the original exact-match grades with the raw answers and compares the derived matrices with the released panels. Keep the cache outside Git.

```sh
python -B scripts/studies/tier/prepare.py .work/helm76 --check
```

## What is being replayed?

- Each original prompt trial has one deterministic answer per model. The two follow-up slots use the other two trials in cyclic order. Models within each trial were shown exactly the same prompt. Agreement between both follow-ups replaces the first answer. Disagreement keeps it.
- `panels.json` contains [sampling frame, comment index, reference class, matrix]. Model rows follow the manifest. Each row has three cells [answer code, negative log probability in millionths, exact-match grade, output tokens]. Codes 0 and 1 represent False and True. Other codes are distinct invalid outputs. No raw comments, prompts or model text are required for the default replay.
- `run.mjs` passes neither the sampling frame nor the test label or grades to the allocator. The previous quota learner is frozen. All rows use topic slot 0. The two halves of the independent gate sample trade places as gate and query to reconstruct proposals from the training-only arms. The full gate is retained for the legacy decision. `policy.json` indexes each cell by 6 times receiver plus 2 times the capped answer code plus a bit for surprise at or above 0.30.
- `decisions.csv` has one row per test comment. Each field encodes the 15 receiver-major starting positions. Each letter A through Y denotes a pair of follow-up providers at offset 5 times the first provider plus the second. The caps column records the maximum peer count. It grants no access to new content.
- O keeps the original answer. V uses two private attempts. U assigns the two strongest historical peers. M keeps one private attempt and uses the strongest peer. F fixes the historical best pair and N chooses the pair using the initial answer. A uses the previous receiver-wide admission. B permits either the full proposal or private review. T also allows a single peer when full admission fails.
- `audit.py` imports the pinned Python implementation from study 75, then reconstructs the new limits and all 776,400 allocations before scoring. The report groups 15 starts into one observation per comment. Entries in `summary.json` under caps express contributions to overall differences, already weighted by frequency. Routes are indexed by receiver then provider.
- `accounting.py` decomposes each observed difference against V, B, A and N by cap and reference class. Each ledger has three rows for caps 0, 1, 2 with columns for False and True. A new or missed fix contributes ±1000. Preserving or losing a correct starting answer contributes ±1500. The accounting uses outcomes only after the decisions are frozen.
- `barriers.py` traces which gate condition failed first, in the order sample support, overall signal and class veto. It also counts wrong starts with no correct follow-up, at least one correct answer but no admissible agreeing pair among the 21 possible actions, or an available agreeing pair. These are post-scoring diagnostics. No selector has access to this oracle.
- The frames reflect the surviving archive after deduplication. They describe the sampling of mentions in comments. They do not identify authors or reproduce the complete WILDS group membership table. Results are conditional on archived outputs and fixed models. A failed statistical decision does not cause the reproducibility check to fail.

# Study 74 · WikiFact with a fixed five-answer budget

[Registration at the pre-scoring commit](https://github.com/symmetryseeker/dsh-akn-plugin/blob/a9491eb8c376796a70aeab92090b0bfe4ec619ed/docs/study-74-plan.md) · [Report](../../../docs/source-study-74.md) · [HELM source manifest](./inputs.json) · [Reference score manifest](./reference.json)

Use Node 24, the locked pnpm dependencies and Python 3.10+ with assertions enabled. From the repository root, reproduce the analysis without downloading data or making model requests.

```sh
pnpm build
node --test test/source-review.test.mjs
node scripts/studies/source/run.mjs --check
python -B scripts/studies/source/audit.py
python -B scripts/studies/source/accounting.py
python -B scripts/studies/source/figure.py
git diff --exit-code -- assets/source-74.svg assets/source-74-dark.svg
```

To check extraction and scoring against public HELM archives, run the following in order. The first command caches 50 scenario states and the index. The second caches 50 official per-instance score files, comparing both top-ranked and any-hit grades. They take longer than the offline check. Keep the cache outside the release. Digest checks use decompressed archive bytes and LF-normalized source files.

```sh
python -B scripts/studies/source/prepare.py .work/helm74 --check
python -B scripts/studies/source/reference.py .work/helm74 --check
```

## Files and estimand

- `panels.json` holds 465 validation records [relation, matrix] and 7,459 test records [relation, entity group, matrix]. Each 5 × 5 matrix holds five permuted draws per model. A cell is [question-local answer code, rounded negative log probability in millionths, binary grade, original position, top-likelihood flag, archived token count]. No raw answers or prompts are needed for offline replay.
- `run.mjs` supplies the router with just five panel-local codes, source slots and rounded scores per request, plus scope and schedule metadata. No fitting on test outcomes. The private arm P uses the recipient's row and A uses the corresponding column. The model selected per relation by validation top-likelihood accuracy is recorded in `policy.json`.
- `choices.csv` encodes 25 selected cells per arm in row-major recipient order. A through Y denote cell offsets 0 through 24. O keeps the initial draw. H uses the highest private log probability, V private plurality and S the preselected single model. C accepts the common mixed-panel recommendation. G allows a directed veto and R uses a marginal veto. A evaluates every candidate. U uses mixed-panel plurality.
- `audit.py` independently reconstructs all 1,864,750 choices with integer rounding, then computes `summary.json`. Utility relative to O pays 1000 for a fix and charges 1500 for a regression, with 4.5 extra cost for each five-answer arm. The 25 starting cells are averaged within question, then questions within entity. Paired intervals use 7,449 equally weighted entities. Routes are indexed by receiver, then provider. Diagonal entries retain the initial draw.
- `accounting.py` provides a post-scoring decomposition of A minus P. The categories in `accounting.json` condition on answer correctness and cannot be used for routing. They add up to each reported recipient difference before rounding.

Both preregistered average comparisons cleared the +10 margin. The receiver check failed for BLOOM, and evaluating every candidate fell short of the common recommendation with veto. These comparisons concern five fixed archived models, one prompt trial and one task family. They leave live agent performance, long-term transfer and inference costs unresolved.

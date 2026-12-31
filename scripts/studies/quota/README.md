# Study 75 · Assigning two follow-ups before seeing their answers

[Pre-scoring registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/3964886b69119a96919257f402786e36abbf3c64/docs/study-75-plan.md) · [Report](../../../docs/quota-study-75.md) · [Locked public inputs](./inputs.json)

From the repository root, use Node 24, the locked pnpm dependencies and Python 3.10+ with assertions enabled. The default replay is offline.

```sh
pnpm build
node --test test/quota.test.mjs
node scripts/studies/quota/run.mjs --check
python -B scripts/studies/quota/audit.py
python -B scripts/studies/quota/admission.py
python -B scripts/studies/quota/figure.py
git diff --exit-code -- assets/quota-75.svg assets/quota-75-dark.svg
```

To reconstruct the numeric panels and independently compare raw answers with HELM's exact-match scores, run both commands below. They use 25 public scenario states and 25 public per-instance files. Store the compressed downloads in a local cache outside the release. The hashes cover uncompressed bytes. The second command also checks original inputs later excluded for incomplete demonstrations or split overlap.

```sh
python -B scripts/studies/quota/prepare.py .work/helm75 --check
python -B scripts/studies/quota/reference.py .work/helm75
```

## Reproduction notes

- `panels.json` partitions train, gate and test into disjoint groups. Each row is [task, group, matrix]. Matrix rows follow the five source slots in the manifest. Columns are the three HELM prompt trials. A cell holds a task-local answer identifier, negative log probability in millionths, exact-match grade and archived output token count. The released panels contain no raw prompts or responses.
- `run.mjs` exposes only the current answer identifier, generation score and schedule metadata to the test allocator. The next two prompt slots follow cyclic order. An allocator cannot see either follow-up or the test grades. Archive availability and authorization are host obligations.
- `decisions.csv` holds 15 starting positions per question in receiver-major order. Each letter from A to Y encodes an ordered source pair with offset 5 times the first source plus the second. V assigns both to the receiver, U uses two top historical peers, M uses the receiver and one top peer, F learns a fixed pair, N uses first-answer features, A uses N after independent admission and V otherwise. `admitted.json` uses task then receiver order.
- `audit.py` rebuilds 246,960 allocations with integer arithmetic before joining the outcomes. Two agreeing follow-ups determine the final answer. If they disagree, the initial answer stands. O is the initial answer alone. The 15 starts are averaged within each question, then questions within each group. The primary analysis uses 2,256 equally weighted groups. `summary.json` records gains, regressions and matched differences. The sent matrix is indexed by receiver then provider, including private follow-ups on its diagonal.
- `admission.py` reconstructs each independent gate and reconciles A minus N against the original analysis. In `admission.json`, gate_delta compares N with V on gate data. test_delta compares A with N on held-out data. contribution is the signed contribution of that cell to the group-weighted A minus N. No new policy is fit to the test outcomes.

The receiver check against private majority passed, but the interval lower bound of 9.70 missed the required +10. The remaining comparisons are descriptive. A printed statistical failure is the registered finding, and the replay exits successfully when it reproduces that finding.

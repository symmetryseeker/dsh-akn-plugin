# Study 77 · Evidence for adopting a single peer answer

[Registration at the pre-scoring commit](https://github.com/symmetryseeker/dsh-akn-plugin/blob/6fc99158fe463f6bec506e70c924e6f72c048c23/docs/study-77-plan.md) · [Results](../../../docs/dissent-study-77.md) · [Archive manifest](./inputs.json)

Use Node 24 with the locked pnpm dependencies, and Python 3.10+ with assertions enabled. The default replay is offline.

```sh
pnpm build
node --test test/dissent.test.mjs
node scripts/studies/dissent/run.mjs --check
python -B scripts/studies/dissent/audit.py
python -B scripts/studies/dissent/flow.py
python -B scripts/studies/dissent/figure.py
git diff --exit-code -- assets/dissent-77.svg assets/dissent-77-dark.svg
```

The full archive check downloads 30 HELM scenario states and their 30 per-instance statistics files to a local cache. It compares 60,000 original grades with strict string matches and reconstructs the released numeric panels. Hashes cover decompressed archives and LF-normalized code or registration text. No model requests or execution of downloaded content are required.

```sh
python -B scripts/studies/dissent/prepare.py .work/helm77 --check
```

## Reading the files

- `panels.json` contains [mode, generation group, input, reference, cells]. Token codes start at 1 following the manifest alphabet. Induction inputs contain the two results, matching inputs the four options followed by their target result, and substitution inputs the rule followed by variable bindings. The induction prefix is parsed before encoding. An empty sequence indicates malformed output. The first cell field is a question-local string ID preserving equality even between malformed answers.
- Each cell stores [string ID, encoded sequence, HELM grade, token count]. Entries 0–9 are prompt trial 0 in manifest order. Entries 10–14 and 15–19 are trials 1 and 2 for models 5–9. A candidate check receives only its own sequence and the task. The verifier never sees a reference. Only validation grades enter the historical rank in `wins.json`.
- `choices.csv` has one row per test question. Digits 0, 1 and 2 select the receiver or the first or second peer. Common panels are enumerated by cohort, receiver and lexicographic unordered peer pair. The eight arms are O initial, M majority, G veto with agreement, C syntax-only, D sole survivor with full checks, R historical rank, F filtered historical rank and H historical tie-breaking after rejection. The private column has five ordered receivers and the mixed column enumerates 12 ordered peer pairs for each receiver in cohort two. Both use D.
- `audit.py` implements the rules independently using gap lengths and word counts. It verifies all 3,000 references, every encoded grade and 842,025 selections before computing paired statistics. The three modes share generation indices. Each of the 515 retained indices receives equal weight. The private arm has 12 times fewer panels than the mixed arm and is averaged separately before pairing. The full common-panel source matrix in `summary.json` is indexed by receiver, then selected provider.
- `flow.py` uses held-out outcomes strictly for retrospective accounting. It reconciles shared-only, private-only, both, neither and initially correct strata for each matched receiver. Each private decision is paired 12 times without increasing the effective sample size. The five-by-five matrix in `flow.json` is ordered by receiver and selected provider, using models 5–9.
- The check in `conditions.mjs` is specific to [HELM Synthetic Reasoning](https://github.com/stanford-crfm/helm/blob/v0.3.0/src/helm/benchmark/scenarios/synthetic_reasoning_scenario.py). New tasks require their own trusted verifier. The host must bind the scope, rules, task, answer IDs and origin permissions to authenticated revisions before calling the offline adjudicator. The code grants no new permissions.

All three primary differences and the matched provider comparison passed. The filtered historical rank earned higher net utility, and BLOOM lost accuracy when its two private retries were replaced by peers. These are archived model responses on a synthetic benchmark. No live agents or long-term learning were measured.

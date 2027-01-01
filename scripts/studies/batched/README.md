# Study 84 · Batched review on Multiverse

[Protocol](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e99c80180fa379e38b2372399c26e399dae28631/docs/study-84-plan.md) · [Fixed probability panels before scoring](https://github.com/symmetryseeker/dsh-akn-plugin/tree/c20985eae6d8a262d01760958fa64a16129dab8f/scripts/studies/batched/panels) · [Results and bounds](../../../docs/batched-study-84.md)

## Offline replay

Run at the repository root with Node 24, the repository pnpm dependencies and Python 3.11 or newer. After dependency installation the replay needs only tracked files and the Python standard library.

```sh
pnpm build
node --test test/batch-review.test.mjs
node scripts/studies/batched/run.mjs --check
python3 -B scripts/studies/batched/audit.py --check
python3 -B scripts/studies/batched/budget.py --check
python3 -B scripts/studies/batched/figure.py
git diff --exit-code -- assets/batched-84.svg
```

To rebuild classifier outputs separately, run `python -B scripts/studies/batched/make.py .work/batch84 --check` with Python 3.12.0, NumPy 2.4.6 and SciPy 1.17.1. This fetches missing original TRAIN and TEST .ts files by fixed Zenodo record number and verifies their SHA-256 digests. For offline refitting first populate the cache with the original files named as in the [Multiverse archive](https://github.com/aeon-toolkit/multiverse/blob/adc21c11e42c32ab981f7edb2b0d45e1a38f812a/docs/datasets.md). Do not commit raw archives. Numerical differences across hardware and libraries can affect near ties. Test label fields are discarded before numeric parsing.

## Evidence map

- inputs.json binds scripts, the protocol, model dependencies, source digests and split identities. Each panel contains temperatures, calibration Brier numerators and the three probability vectors per item. Method IDs 0, 1 and 2 denote linear kernel ridge, radial kernel ridge and seven nearest neighbors.
- frames.json stores complete decisions, peer order, counts and SHA-256 of the request/reply byte stream per dataset, receiver and mode. run.mjs exchanges bytes locally. audit.py independently reconstructs stops, masks, payloads and headers using the frozen Python review implementation from [study 83](../progressive/).
- summary.json contains the registered primary test and descriptive diagnostics. Savings are averaged over families. A positive number favors the pipeline. Raw byte totals are provided separately. budget.py and budget.json are post-score accounting and feasibility checks. No policy is selected from observed savings.
- The single primary test concerns the total serialized request and reply bytes under the pinned session assumptions. Protocol equality concerns the full ensemble decision. Neither result evaluates prediction accuracy, service latency, transport encryption or online agents.

## Frame conventions

The host installs the same immutable ordered item table and authorized sources at both ends. It verifies source identity, session scope and revision, and rechecks permission before returning individual fragments. One scope reference fixes a session. It is not an authentication secret.

The header is an unsigned zero byte, big-endian 32-bit length excluding the first five bytes, a 32-byte scope reference, big-endian 32-bit logical step and one direction/peer byte. A request uses peer index 0 or 1. A reply sets bit 7. Each request group has a big-endian unsigned 16-bit window index, one operation byte and a little-endian bitmap with one bit per in-window row. No empty groups, extra rows or duplicate windows are allowed. Replies concatenate selected fragments in request order with ascending row positions. See [fragment format](../progressive/README.md).

In pipelined mode window b starts at step b. Prefixes go to the two peers at offsets 0 and 1. Optional refinements follow at offsets 2 and 3. Each enabled channel carries at most one request and one response per step. Windows without a pending request emit no group. Separate mode starts window b at step 4b. All traces are replayed without an external network.

# Study 90 · Peer review before and after exposure to a shared document

[Protocol](https://github.com/symmetryseeker/dsh-akn-plugin/blob/b6d8d579ddcb110c9e475cc4a7ce5dd0a72670b9/docs/study-90-plan.md) · [Frozen routing](https://github.com/symmetryseeker/dsh-akn-plugin/tree/53b913744329c3f6cb658eb780e052b9abb5941f/scripts/studies/exposure) · [Results](../../../docs/exposure-study-90.md)

Use the repository lockfile, Node 24 and Python 3.12. From the repository root, these checks run without an external model or the original text.

```sh
pnpm build
node --test test/exposure-review.test.mjs
node scripts/studies/exposure/replay.mjs --check
python -B scripts/studies/exposure/score.py --check
python -B scripts/studies/exposure/figure.py
git diff --exit-code -- assets/exposure-90.svg
```

## Inputs and provenance

Wu, Wu and Zou released [ClashEval](https://arxiv.org/abs/2404.10198) with [six sets of model outputs](https://github.com/kevinwu23/StanfordClashEval/tree/56e7e0834b8cff17bb53eccd21f04ae916d78254/data/model_responses). The frozen responses and grades are in the same upstream Parquet files. The first pass projects only metadata, model outputs and token probabilities. The second pass attaches existing binary grades. The separation is procedural. No upstream notebooks are executed. The replay does not recreate the paper's balanced subset.

To reconstruct from scratch, use a fresh destination for a public clone. The archive importer uses PyArrow 24. The independent primary audit also uses pandas 3, NumPy and SciPy 1.17.

```sh
git clone --no-checkout https://github.com/kevinwu23/StanfordClashEval.git .work/90/stanford
git -C .work/90/stanford restore --source 56e7e0834b8cff17bb53eccd21f04ae916d78254 --worktree -- data/model_responses
python -B scripts/studies/exposure/archive.py .work/90/stanford/data/model_responses --check
python -B scripts/studies/exposure/archive.py .work/90/stanford/data/model_responses --grades --check
python -B scripts/studies/exposure/verify_raw.py .work/90/stanford/data/model_responses
```

[archive.py](./archive.py) checks six SHA-256 digests before reading, excludes the drug domain, requires rowwise equality of the question and both source versions across all receivers, and identifies source clusters by exact equality of the original text. Identical perturbations can occur more than once. Each retains its archive index. An explicit missing value and a blank normalized response both receive no vote and no credit. The independent audit checks that none of those responses was originally scored correct.

## Portable records

All arrays follow the order Claude Opus, Claude Sonnet, Gemini 1.5 Flash, GPT-3.5, GPT-4o, Llama 3 8B. Each variant ID is its zero-based row in the filtered archive.

- [signals.jsonl](./signals.jsonl) contains one array per question. The fields are question index, source cluster, domain, six private answer keys and a list of variants. Each variant holds the row index, six contextual keys and a string of private calibration decisions. Keys have meaning only within the question. Zero denotes absence. Calibration compares midrank percentiles of mean token probabilities across each receiver's rows. A dash denotes an unavailable method. The policy sees one variant at a time and cannot inspect other variants or grade columns.
- [choices.txt](./choices.txt) stores one line per variant, six consecutive strings of four characters. In each string the positions are D (before exposure), E (same exposure), O (open plurality) and F (first reviewer). P and C refer to the receiver's prior or contextual record. Digits denote another model's prior record by zero-based position. A dash denotes an unresolved item. IDs in [replay.mjs](./replay.mjs) are local fixtures scoped to one decision. The [client](../../../packages/client/src/exposure-review.ts) requires a trusted host to bind provider group, exposure state and authorization to each record.
- [grades.jsonl](./grades.jsonl) uses the same indices, with six binary prior grades and variant tuples of row index, six contextual grades and original-material indicator. No grades, source texts or answer strings are requested by the client.
- [score.py](./score.py) independently reconstructs every decision, then assigns each original 30 units and each modification 3 or 10 units. Each question totals 60 units. Rates in [summary.json](./summary.json) are percentages. Gained and lost answers are measured against each fixed control. Raw counts give each archived row weight one and are intended solely for resource and error accounting. The 18 primary paired contrasts average within 798 original-text clusters before computing standard errors. [verify_raw.py](./verify_raw.py) independently computes their confidence intervals and p-values from the archived answers with SciPy.

Reading a stored judgment carries different costs from generating a new answer. Review counts do not estimate money, tokens or wall-clock latency. Model names refer to the original experiment only.

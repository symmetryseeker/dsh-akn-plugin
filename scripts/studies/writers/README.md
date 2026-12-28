# Study 48 · Equal-budget second decisions on Federated EMNIST

[Plan before prediction](https://github.com/symmetryseeker/dsh-akn-plugin/blob/7ec1985971065e72fce5d4089cc04e3df512bcc7/docs/study-48-plan.md) · [Locked forecasts and scorer before release](https://github.com/symmetryseeker/dsh-akn-plugin/tree/af1631e93b74af59571fa2b5f13d3ec61d5167a0/scripts/studies/writers) · [Results and limits](../../../docs/writers-study-48.md)

Each receiver uses 32 initial examples plus exactly 32 reviewed examples from itself or other writers. The primary comparison holds the local-answer protection rule constant. It missed the prespecified threshold on unfamiliar writers. Direct use of the second decision with peer versus private examples passed a corrected secondary test. This is a local classification study on one corpus. The separate writer pools do not demonstrate transfer across datasets, organizations or language agents.

## Standalone offline check

From the checkout root with Python 3.12 and Node 24, assertions enabled, no model or service access required.

```sh
python -B scripts/studies/writers/test_writers.py
python -B scripts/studies/writers/grade.py
node scripts/studies/writers/verify.mjs
python -B scripts/studies/writers/figure.py
```

The grader checks input, exchange, prediction and target commitments, exact paired counts in [cells.json](./cells.json), all summaries and resampling intervals in [results.json](./results.json). The Node check independently reconstructs decisions, pooled utilities, deletion ranges and one-sided tests using a Bernoulli convolution. Exact p values are rounded in the output files. The estimand is a difference of two utilities measured against a common first answer. Pairing the final answers directly under asymmetric loss changes the estimand.

The target stream has one unsigned byte per evaluated character. It follows the 160 groups in [inputs.json](./inputs.json), first the four history holders then the 16 unfamiliar writers. Within each group predictions run in receiver order. Each receiver evaluates its own held-out characters then the same 16 unfamiliar writers. Each row of predictions.gz contains seven unsigned bytes in order P, L, T, S, D1, D2, D3. P is the first answer. L is the nearest local label. T and S use an additional private batch or a three-peer batch. D1 to D3 each use one other node in circular order. Protected B and G keep P where P equals L and use T or S elsewhere. R applies the same protection to each D and averages the three policy outcomes. In cells.json each triple counts gains, losses and all label changes from P. For R only, counts sum all three possibilities before division by three.

## Optional regeneration from public data

Source material comes from [TensorFlow Federated EMNIST](https://www.tensorflow.org/federated/api_docs/python/tff/simulation/datasets/emnist/load_data), derived from [LEAF](https://leaf.cmu.edu/) and [NIST EMNIST](https://www.nist.gov/itl/products-and-services/emnist-dataset). See the upstream resources for attribution and use conditions. No images, writer identifiers, raw databases or session receipts are included. The 62-class all_train and all_test inputs share writers as supplied. Our unfamiliar-writer evaluation excludes the training examples of those writers entirely.

Download the [pinned public archive](https://storage.googleapis.com/tff-datasets-public/emnist_all.sqlite.lzma?generation=1613692745195443) separately as `.work/study48/public.lzma`. The preparation script checks its SHA-256 before unpacking. Allow about 6 GB of local space. Use a clean checkout with the project dependencies and built CLI, Python 3.12, NumPy 2.4.6 and Node 24. The generation steps below run locally. Omit `--unpack` if the SQLite file is already present. Repeat exchange in a fresh working folder for new receipts. The script resumes completed deliveries from a local study ledger. No personal AEN store is used.

```sh
python -B scripts/studies/writers/prepare.py --unpack
node scripts/studies/writers/exchange.mjs
python -B scripts/studies/writers/predict.py
node scripts/studies/writers/blind.mjs
```

The two inference implementations share the prepared byte vectors. They independently reduce ink values, assemble candidate sets, calculate distances, resolve ties and compare predictions against the frozen stream. The only visible labels are training labels. The test targets are committed by digest before inference, then distributed as anonymous class numbers for offline rescoring. Public inputs remain accessible, so this sequence has no external secrecy guarantee. Each H0 packet contains fixed-width training slot references and reviewed labels. Replays check content and logical IDs. The receipt seal describes only the original local run.

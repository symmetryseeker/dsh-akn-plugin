# Study 49 · One routing decision per stream or per receiver?

[Design before inference](https://github.com/symmetryseeker/dsh-akn-plugin/blob/bc468c8267f44f39ce68bf38e3018c6410a228e8/docs/study-49-plan.md) · [Frozen predictions, routes and scoring](https://github.com/symmetryseeker/dsh-akn-plugin/tree/1d5a2de0eca0f3b6b2ddfb6b757e397ae5b1c03b/scripts/studies/streams) · [Findings](../../../docs/streams-study-49.md)

The primary test compared selection based on 32 prior paired outcomes for one stream against a fixed choice using all five streams for that receiver. Eight of 25 disjoint pools cleared the minimum improvement. Eighteen were required. All secondary tests also missed their declared thresholds.

## Offline reproduction

Run from the repository root with Python 3.12 and Node 24. The archived scoring path uses only their standard libraries. Keep Python assertions enabled.

```sh
node scripts/studies/streams/verify.mjs --blind
python -B scripts/studies/streams/grade.py
node scripts/studies/streams/verify.mjs
python -B scripts/studies/streams/figure.py
```

The first command reconstructs all route choices from calibration feedback only. The second verifies the hashes and reproduces [results.json](./results.json), including all paired bootstrap intervals. The third independently checks the pool, source and receiver estimates, direction probabilities and Holm decisions. It uses the same frozen classifier outputs. The final command regenerates both plots.

Inside the gzip files every entry is an unsigned byte. Stream order is receiver 0–99, then its own stream and the four novel streams in its pool. cal.gz contains 32 rows of P, T, S and training label per stream. P is the first prediction, T the private review, S the peer review. routes.gz holds the A, F and D binary choices (1 selects S). pred.gz holds the three test predictions per position in P, T, S order. labels.gz has a single test class per character, ordered by the 100 original writers and then the 100 held-out writers. The lengths are in inputs.json. The four receivers share the novel streams in each pool. Repeated positions are never treated as additional independent pools.

## Regenerating inputs and predictions

See the [Study 48 data notes](../writers/README.md) for upstream attribution and the pinned [Federated EMNIST](https://www.tensorflow.org/federated/api_docs/python/tff/simulation/datasets/emnist/load_data) archive. Only anonymous derived classification records are published. Place the archive at `.work/study48/public.lzma`. Keep or regenerate the Study 48 train.bin and query.bin with its preparation script to check cross-study duplication. No earlier test labels are needed. Use the built project, NumPy 2.4.6 and around 6 GB of free space for the additional SQLite copy.

```sh
python -B scripts/studies/streams/split.py
node scripts/studies/streams/exchange.mjs
python -B scripts/studies/streams/blind.py
```

The splitter uses the untouched writer complement and rejects repeated vectors. The local MCP exchange resumes completed reads from an isolated study ledger. To check fresh delivery, use a clean study folder. The verifier compares the fixed payload and returned labels. The receipt digest documents the original run. Prediction and source selection never read test labels. All five streams have stable keys for calibration and evaluation. The evaluation does not infer those keys from data.

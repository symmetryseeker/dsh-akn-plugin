# Selective pair queries on SWE-bench Multilingual

Recompute from the repository root with Python 3.10+ and Node 22+. The default path is offline. It needs no API keys or third-party packages.

```sh
python -B scripts/studies/bounds/replay.py
python -B scripts/studies/bounds/certificates.py
python -B scripts/studies/bounds/structure.py
python -B scripts/studies/bounds/equal_audits.py
node scripts/studies/bounds/check.mjs
node scripts/studies/bounds/messages.mjs
git diff --exit-code -- scripts/studies/bounds
```

- [Plan](../../../docs/study-30-31-plan.md), [results](../../../docs/bounds-study-30-31.md), [theory and counterexample](../../../docs/pair-query-theory.md).
- `panel.csv` holds a split, repository, timestamp, issue ID and eleven binary resolved flags per row. The historical split comes first. A zero is an unresolved issue. There are no missing entries.
- `route.py` only receives history. Parameters are in hundredths of one corrected answer. Local wins ties, then the smaller column index. `replay.py` writes `summary.json`. Each byReceiver array contains the chosen zero-based index, gains, regressions and utility after the fee. byRepoCents uses hundredths. The audit list contains the ordered queried indices for each receiver. Random results are exact expectations.
- `certificates.py` writes `certificates.json`. Each panel entry holds the minimum and actual queries. This follow-up uses only historical rows. The toy check enumerates all candidate disclosures for each of four receivers. The subgroup stress test uses the proven formula. It is not an independent replication.
- `structure.py` tests the one-hop property with the historical split only. [The recorded graphs](./structure.json) contain zero-based peer choices. A nonterminal receiver selects a peer who would also switch. A cycle excludes self-loops. This diagnostic does not change the one-step scoring protocol.
- `equal_audits.py` varies only the overlap of sampled historical rows at a fixed number of reads per direction. It writes [exploratory summaries](./equal_audits.json). Use Python 3.12 for the original random sample sequence. The optional flag `--ledger` also emits an untracked equal_audits.csv with all 3,000 action vectors. These draws reuse the panel.
- `check.mjs` separately reimplements centralized selection, changes all held-out outcomes before selection, checks the 12 price settings and enumerates all sign flips. This checks code agreement, not external replication.
- `messages.mjs` serializes and decodes four in-memory protocols over the 148 historical rows only. It writes [packet counts](./messages.json) and compares the actions against the dense reference. It does not open sockets. The [post hoc protocol audit](../../../docs/bounds-study-30-31.md) specifies the encoding and trust assumptions.

## Optional source rebuild

Use Python 3.12 with pyarrow 24.0.0 and requests 2.33.0. Run `python -B scripts/studies/bounds/prepare.py`, then the offline sequence. The script checks all 12 source hashes against [sources.json](./sources.json) and caches files under the ignored .work/study30 directory. It reads only IDs, repositories, creation times and resolved flags. No model calls, test execution or patches are involved. The original [dataset](https://huggingface.co/datasets/SWE-bench/SWE-bench_Multilingual) and [submission archives](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/multilingual) retain their respective terms.

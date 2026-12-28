# Study 33 · Delayed evidence, staggered cutoffs and one-hop repair

[Study 34](../../../docs/transfer-study-34-36.md) reuses the same panel. The category replay adds twelve combinations of information scope, updating, feedback delay and routing objective. The independent Node check verifies all twelve over each order and both evaluation windows.

[Plan frozen before scoring](../../../docs/study-33-plan.md) · [Findings and derivation](../../../docs/clocks-study-33.md) · [Source manifest](./source.json) · [Results](./summary.json)

Run from the repository root with Python 3.12 and Node 22+. No inference services, network access or extra packages are needed for the default replay.

```sh
python -B scripts/studies/clocks/check.py
python -B scripts/studies/clocks/replay.py
python -B scripts/studies/clocks/categories.py
node scripts/studies/clocks/check.mjs
python -B scripts/studies/clocks/figure.py
git diff --exit-code -- scripts/studies/clocks assets/clocks-33.svg assets/clocks-33-dark.svg
```

Each panel row aggregates one batch. Batch -1 is the seed for its category. Scores are integer millionths. The 41 totals are followed by the sums of absolute differences for all unordered model pairs in lexicographic index order. For a batch of n issues, let D be the sum of absolute differences and Q the peer total minus the receiver total. Then gain equals (D+Q)/2 and regression equals (D-Q)/2. Four times the scaled utility is 5Q−D−40000n for a switch. Local actions have zero utility. The preparation step verifies both quantities against the original per-issue scores.

In the results file, recent1 and long1 mean a single lag of one period. The suffixes sync, stagger and repair use five phases starting at the given lag. For each starting category, the raw arrays store the full timeline and then only the first two periods following each category change. The array fields follow keys. Utility totals are in units of 1/4,000,000. The minimum phase is counted once per phase in worst4 so both utilities have the same denominator. Divide by positions and multiply by 1,000 after converting units. Cycle counts use graphs as denominator. Nonterminal choices use graphs times 41. The hashes encode zero-based action bytes ordered by period, phase and receiver.

Python uses history prefixes. The second implementation in JavaScript instead updates scores after each period and reads the stored policies at the applicable delay. It checks action hashes and raw outcomes for every policy and order. The boundary tests cover all 50 periods and eight delays and also replace unseen batches at selected transitions. These are checks on the same underlying data.

## Optional source reconstruction

The public [LiveBench judgment archive](https://huggingface.co/datasets/livebench/model_judgment/tree/5896e3b11081702c7f93f4733605fa4f5a072a11) is maintained by the [LiveBench project](https://github.com/LiveBench/LiveBench). See [White et al., LiveBench](https://arxiv.org/abs/2406.19314). Source material remains subject to its original terms. We use only aggregate derivatives of released scores. No question text, answers or executable submissions are distributed.

With Python 3.12 and pyarrow 24.0.0, run `python -B scripts/studies/clocks/prepare.py` and then repeat the offline steps. The source is cached under .work/study33 after digest verification. All non-coding categories are retained. Complete coverage is required before model selection. This version of the data, the replay and its simulated delays do not reproduce a LiveBench leaderboard score.

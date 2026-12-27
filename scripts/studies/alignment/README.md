# Study 32 · Crossing task boundaries with matched historical reads

[Plan frozen before scoring](../../../docs/study-32-plan.md) · [Report and proof](../../../docs/alignment-study-32.md) · [Source accounting](./flow.json) · [Results](./summary.json)

Run these commands from the repository root with Python 3.12 and Node.js 22 or later. Use python3 on systems that expose Python under that name. The replay needs only the standard libraries, the committed derived score matrix and no network access.

```sh
python -B scripts/studies/alignment/replay.py
python -B scripts/studies/alignment/draws.py | node scripts/studies/alignment/check.mjs
python -B scripts/studies/alignment/figure.py
git diff --exit-code -- scripts/studies/alignment assets/alignment-32.svg assets/alignment-32-dark.svg
```

The hashes in actions cover all selected peer indices in block, draw, receiver order, as unsigned bytes. The verifier consumes only history sample indices from Python. It independently computes routes from historical scores, checks every action hash, then reads held-out scores for grading. Negative utility and cycle frequencies and the exact block statistics must match across both evaluation splits and all six tasks. This checks implementations on a shared sample schedule.

Scores in panel.csv are integer millionths. Each block entry in summary.json stores three exact values. The first two sum utility in half-millionths over 500 draws and the worst 25 draws, respectively. Divide each by twice one million, the number of draws, the number of questions and five receivers, then multiply by 1,000 to report V. The third is a decimal string for the sum over receiver pairs of the integer covariance numerators. Divide by ten times the square of (500 × question count × one million). Correlations exclude zero-variance pairs. All aggregate results average ten equal blocks. Lower-tail units refer to network utility over sampled histories.

## Optional reconstruction from upstream

```sh
python -B scripts/studies/alignment/prepare.py
```

The source is [Newbeing, PACE LLMRouterBench reproduction assets](https://huggingface.co/datasets/Newbeing/PACE-LLMRouterBench/tree/274ce7b1466eee99e239ea948e3e6bf1d39ef468/data), listed as MIT by its publisher. Credit also goes to [Li et al., LLMRouterBench, Findings of ACL 2026](https://aclanthology.org/2026.findings-acl.1881/) and the original benchmark creators. The source material retains its applicable terms. We retain derived numeric scores and task names only, after split filtering, normalized duplicate detection and rounding. The original prompts, completions and reference answers are excluded from this repository. The results do not reproduce a published leaderboard metric.

Reconstruction downloads approximately 599 MB into .work/study32 and checks SHA-256 digests against the three pinned source objects. No downloaded code is executed. Run the offline steps again to verify reconstruction.

# Study 94 · Reopening a decision under matched review costs

[Locked design](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e026ba96ce598600c5a0e7e6c851d61ae3799409/docs/study-94-plan.md) · [Calibration and commitments](./lock.json) · [Decision module](../../../packages/client/src/reproposal.ts)

The question is whether the receiver should consider answers outside its initial top two when another source disagrees. Five classifier distributions form the initial pool. One panel supplies a vector of counts for each selected position. Every intervention sees the same request list and panel for the corresponding position. No request goes to a real agent, model or human.

The split uses original images. All four perturbations stay together. The first 200 images provide the calibration history, the remaining 1,000 form 100 batches of ten images. The same two sets are used under both model conditions. The planner sees indices and perturbation levels, never filenames or test labels. The host provides authorized inputs. An opaque index is not evidence of permission or of independence.

## Reproduce decisions before accessing test targets

Use Node 24, pnpm with the locked dependencies, Python 3.12, NumPy and SciPy. All commands run from the repository root. For Windows PowerShell, use curl.exe for curl. The three public files come from the [Steyvers et al. OSF deposit](https://osf.io/2ntrf/) and are checked against its published SHA-256 values. Keep those files local. Only the selected fields enter the computation. No participant identifier, confidence, latency, image name or individual rating is in a committed output.

```sh
python -c "from pathlib import Path; Path('.work/94').mkdir(parents=True,exist_ok=True)"
curl -fsSL https://osf.io/download/up8dj/ -o .work/94/up8dj.csv
curl -fsSL https://osf.io/download/6hb3y/ -o .work/94/6hb3y.csv
curl -fsSL https://osf.io/download/k2syr/ -o .work/94/k2syr.csv
pnpm build
node --test test/reproposal.test.mjs
python -B scripts/studies/reproposal/archive.py .work/94
node scripts/studies/reproposal/route.mjs .work/94
python -B scripts/studies/reproposal/verify.py .work/94
```

[archive.py](./archive.py) produces calibration labels only. The two test partitions contain model reports and anonymous panel counts in separate files. [route.mjs](./route.mjs) writes a UTF-8 JSON list of [state, batch, ordered requests] triples before opening test counts. The decision file contains [state, batch, answers] triples. Both use compact serialization with a final LF. The default is to check the lock. The original run used `--freeze` once on a missing lock. [verify.py](./verify.py) recalculates every fit and answer independently. Neither program reads test categories.

The archive has 28,997 responses across 4,800 positions. There are 4,603 panels of size six and 197 of size seven. We retain every vote. A majority means strictly more than half of the recorded total. The release cannot establish independent individual judgments merely from the counts.

## Scoring

The final join requires a separate copy of the public decision lock. [grade.py](./grade.py) checks both local digests and the lock, then checks that all classifier rows and the human archive agree on the reference class across all views of each image. No scoring uses the majority as ground truth.

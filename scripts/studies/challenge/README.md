# Study 92 · Allocating evidence checks under a five-per-batch limit

[Protocol](https://github.com/symmetryseeker/dsh-akn-plugin/blob/23d2cd7ea8fbbe1e7c5492938743e72e99870453/docs/study-92-plan.md) · [Decisions frozen before grading](https://github.com/symmetryseeker/dsh-akn-plugin/tree/781c919a9a913b98fe68516ad2f1be9817765f68/scripts/studies/challenge) · [Report](../../../docs/challenge-study-92.md)

## Check without any upstream records

From the repository root with locked dependencies installed, Node 24 and Python 3.12:

```sh
pnpm build
node --test test/challenge-allocation.test.mjs test/challenge-bounds.test.mjs
python -B scripts/studies/challenge/score.py --check
python -B scripts/studies/challenge/figure.py
git diff --exit-code -- assets/challenge-92.svg
```

[batches.csv](./batches.csv) contains 100 rows per receiver in order DenseNet, r_low_acc, PreResNet, ResNet. Each row is a batch of 100 items. Eligible counts disputes. SharedRequests counts items selected by both D and Q, a descriptive overlap diagnostic. Reads and Votes give the number of panels and underlying votes represented. U uses the D schedule. OK and Held are correct and unresolved counts. Gain and loss are transitions into and out of correctness for D relative to the named control. An unresolved response receives no accuracy credit. [summary.json](./summary.json) contains all effects, uncertainty, resource counts and the digests. The CI checks arithmetic and the chart from the published counts.

## Rebuild from the pinned public releases

Use an empty workspace under `.work/92` and install NumPy and SciPy locally. Only file downloads require network access. For the NumPy binary use a byte-preserving transfer. The commands below use `curl.exe` on Windows, or substitute `curl` on Linux.

```sh
git clone --no-checkout https://github.com/GavinKerrigan/conf_matrix_and_calibration.git .work/92/arch
git -C .work/92/arch restore --source 3b9cf13df58861a87549fe5d36017c1387aceb08 --worktree -- cifar10h
curl.exe -fsSL https://raw.githubusercontent.com/jcpeterson/cifar-10h/389f22d9d300ec71a4c44735d46f550c94b957ab/data/cifar10h-counts.npy -o .work/92/cifar10h-counts.npy
python -B scripts/studies/challenge/archive.py .work/92
node scripts/studies/challenge/route.mjs .work/92 --check
python -B scripts/studies/challenge/check_routes.py .work/92
python -B scripts/studies/challenge/summarize.py .work/92 --check
python -B scripts/studies/challenge/verify_scores.py .work/92
```

[archive.py](./archive.py) checks all five file hashes, normalizes probabilities to integer millionths with decimal arithmetic and checks human-count alignment. It projects no original label column by default. [route.mjs](./route.mjs) writes schedules before opening the panel file and uses the [local allocation code](../../../packages/client/src/challenge-allocation.ts) and [three-way decision rule](../../../packages/client/src/evidence-challenge.ts). A batch entry in requests.json lists receiver number, batch number, ordered items and request lists D, Q, L, A. The per-item records in decisions.json hold the original position, eligibility indicator, peer proposal and answers C, G, L, Q, F, U, A, D. Null means withheld. The SHA-256 commitments in [lock.json](./lock.json) refer to compact, LF-terminated JSON. The NumPy checker independently reconstructs every request and action. [summarize.py](./summarize.py) checks the commitments before linking targets and [verify_scores.py](./verify_scores.py) checks paired effects directly against raw targets using SciPy.

## Sources and scope

[Peterson, Battleday, Griffiths and Russakovsky, ICCV 2019](https://arxiv.org/abs/1908.07086) released [CIFAR-10H](https://github.com/jcpeterson/cifar-10h/tree/389f22d9d300ec71a4c44735d46f550c94b957ab) under [CC BY-NC-SA 4.0](https://github.com/jcpeterson/cifar-10h/blob/389f22d9d300ec71a4c44735d46f550c94b957ab/LICENSE.txt). [Kerrigan, Smyth and Steyvers, NeurIPS 2021](https://arxiv.org/abs/2109.14591) provide [the paired model files](https://github.com/GavinKerrigan/conf_matrix_and_calibration/tree/3b9cf13df58861a87549fe5d36017c1387aceb08/cifar10h). This research replay uses strict majorities of archived human counts and aggregates outcomes by batch. Keep raw and derived per-item files local and respect the source terms. The repository includes original implementation code, commitments and aggregate statistics only. The official CIFAR-10 labels and the extra human panels have different roles. They describe the same images. This test does not attest independent upstream provenance, deploy a verifier, or estimate the cost of obtaining a panel in production.

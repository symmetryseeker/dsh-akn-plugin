# Study 47 · Retaining locally supported predictions

[Design before prediction](https://github.com/symmetryseeker/dsh-akn-plugin/blob/32ab6ab339f55097cbfd7803c3c6be44f38f0cff/docs/study-47-plan.md) · [Locked predictions and scoring before release of targets](https://github.com/symmetryseeker/dsh-akn-plugin/tree/2f8cc79290b77390ce06b528c9d1ca27586044b4/scripts/studies/retention) · [Results and limitations](../../../docs/retention-study-47.md)

Eighteen UCI classification datasets test a rule suggested by a retrospective BANKING77 replay. Keep the private prediction P if its class matches the nearest reviewed private example L. Otherwise use S, the same classifier run on the local and three peer histories. The primary comparison against always using S missed the predeclared breadth threshold. The secondary comparison against private P passed after Holm correction. It includes extra data and computation. No language model was called.

## Offline checks

Run from the repository root with Python 3.12 and Node 24. These checks use the standard libraries and archived artifacts only. Python assertions must be enabled.

```sh
python -B scripts/studies/retention/origin.py
python -B scripts/studies/retention/test_retention.py
python -B scripts/studies/retention/grade.py
node scripts/studies/retention/verify.mjs
python -B scripts/studies/retention/figure.py
```

The first command checks the separate, exploratory Study 12 calculation using that study's public evidence. It contributes no observations to Study 47. The grader checks SHA-256 commitments, reconstructs [the 288 cells](./cells.json) and [all results](./results.json) including bootstrap intervals. The Node verifier recomputes the estimators from saved and forgone transitions and enumerates the direction vectors. The SVGs are deterministic.

The raw bytes inside predictions.gz are triples of unsigned bytes in P, S, L order. The outer loop follows inputs.json insertion order. Within a dataset the loops are allocation 0–3, receiver 0–3, then query in increasing original row order. labels.gz contains a UTF-8 JSON object mapping each dataset to one vector of indices into the sorted class names. Repeat that vector for each of the 16 cells. The independent unit for inference is a dataset.

## From original files

The optional download retrieves only the specified archives from the UCI repository. For offline use, put the originals at `.work/study47/<UCI numeric ID>.zip` and omit `--download`. Preparation checks the member digests, visible splits and target commitment. A fresh trial of local MCP requires the project's installed dependencies and built CLI. It writes synthetic study-specific drafts to isolated SQLite stores. Use a clean checkout for independent receipts. The published receipt seal describes the original run. Fresh message IDs and readback digests are checked for stable content, while local recipe metadata may differ. Python prediction used NumPy 2.4.6. The independent Node implementation requires no NumPy.

```sh
python -B scripts/studies/retention/prepare.py --download
python -B scripts/studies/retention/histories.py
node scripts/studies/retention/exchange.mjs
python -B scripts/studies/retention/predict.py
node scripts/studies/retention/blind.mjs
```

Both implementations reproduce all source assignments and all 366,608 prediction triples before opening the held-out target file. They share the prepared vectors and public split specification. Predictions and scoring were frozen in separate commits. This provides a reproducible sequence within one project and does not establish third-party blinding.

## Public data

See [member names](./sources.txt) and [file hashes and download links](./inputs.json). The archives and feature vectors are excluded from the repository. Dataset attribution, terms, versions and citation recommendations are on the respective UCI pages.

[balance](https://archive.ics.uci.edu/dataset/12/balance+scale) · [car](https://archive.ics.uci.edu/dataset/19/car+evaluation) · [chess](https://archive.ics.uci.edu/dataset/22/chess+king+rook+vs+king+pawn) · [glass](https://archive.ics.uci.edu/dataset/42/glass+identification) · [segment](https://archive.ics.uci.edu/dataset/50/image+segmentation) · [ionosphere](https://archive.ics.uci.edu/dataset/52/ionosphere) · [iris](https://archive.ics.uci.edu/dataset/53/iris) · [spam](https://archive.ics.uci.edu/dataset/94/spambase) · [wine](https://archive.ics.uci.edu/dataset/109/wine) · [vehicle](https://archive.ics.uci.edu/dataset/149/statlog+vehicle+silhouettes) · [sonar](https://archive.ics.uci.edu/dataset/151/connectionist+bench+sonar+mines+vs+rocks) · [telescope](https://archive.ics.uci.edu/dataset/159/magic+gamma+telescope) · [wall](https://archive.ics.uci.edu/dataset/194/wall+following+robot+navigation+data) · [steel](https://archive.ics.uci.edu/dataset/198/steel+plates+faults) · [seeds](https://archive.ics.uci.edu/dataset/236/seeds) · [climate](https://archive.ics.uci.edu/dataset/252/climate+model+simulation+crashes) · [banknote](https://archive.ics.uci.edu/dataset/267/banknote+authentication) · [wifi](https://archive.ics.uci.edu/dataset/422/wireless+indoor+localization)

The few-shot splits are specific to this study. Segmentation retains training vectors on collisions and removes overlapping test vectors. Other datasets have a deterministic within-class split after deduplication. The costs are declared utility weights. Online queries, transaction prices, cross-organization delivery and real agent task success are outside the measurement.

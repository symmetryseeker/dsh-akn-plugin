# Study 69 · delayed admission on five HELM Lite LegalBench tasks

[Registered design](https://github.com/symmetryseeker/dsh-akn-plugin/blob/b4833d2c4eaa202b83de21bc928c511ef761f680/docs/study-69-plan.md) · [Report and limitations](../../../docs/feedback-study-69.md) · [Pinned sources](./inputs.json)

## Offline replay

With Node 24, locked dependencies and Python 3.10 or newer, run from the repository root

```sh
pnpm build
node --test test/delayed-admission.test.mjs
node scripts/studies/feedback/run.mjs --check
python -B scripts/studies/feedback/audit.py
python -B scripts/studies/feedback/figure.py
```

The client validates the disjoint cohorts, item budget, revision, sequence, expected delivery tick and complete receiver counts. The host is responsible for authentication, authority and the truth of the tallies. The Python audit independently recalculates vote weights, every read and final decision, scheduled deliveries, all fee allocations and the fixed testing order. Replay uses no hosted model.

## Files

- [panels.json](./panels.json) holds anonymous votes and grades grouped by task, phase and text cluster. Five votes are in the model order of the input manifest. Valid labels are renumbered per item in first-nomination order. An unrecognized response is −1. An unrepresented target is −2.
- [models.json](./models.json) contains frozen integer weights, prior hit counts and preference order. [ticks.csv](./ticks.csv) records each task clock. Read fixed and current as five-character masks with leading zeros. A delivery contains the originating probe tick, including zero. Counts are cumulative usable clusters by receiver.
- [probes.csv](./probes.csv) lists valid shadow reads including any still pending at the end. [decisions.csv](./decisions.csv) contains only scored positions. Paths are ordered strings of peer slot IDs, sometimes empty. Every probe is separate from the scoring cohort.
- [groups.csv](./groups.csv) records aggregate counts and sums per task, evaluation cluster, receiver and arm. Before excludes communication costs. Regular deducts evaluation reads. Net additionally charges A and E for identical shadow work spread over the task's evaluation items per receiver. [summary.json](./summary.json) includes the registered intervals and all controls.

## Optional source audit

Run `python -B scripts/studies/feedback/prepare.py .work/helm69 --check` to fetch missing public Stanford files and verify SHA-256 digests, instance alignment, normalized grades and the anonymous ledger. A local cache can instead supply `runs_to_run_suites.json` and, for each task and model index, `{task}-{index}-instances.json` and `{task}-{index}-display_predictions.json`. The original registration used `--freeze`. Writers require fresh output paths. Neither questions nor model text are redistributed.

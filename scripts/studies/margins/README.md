# Study 46 · what the historical Codex trials identify

[Retrospective plan](../../../docs/study-46-plan.md) · [Results and limits](../../../docs/codex-margins-study-46.md) · [Machine-readable output](./summary.json)

Use the original repository checkout and the lockfile. Once the dependencies are available, the following commands run locally without model requests. The three published datasets remain under [live](../live/), [hard](../hard/) and [private](../private/).

```sh
pnpm build
node scripts/studies/margins/replay.mjs
python -B scripts/studies/margins/verify.py
git diff --exit-code -- scripts/studies/margins
```

The Node replay invokes each study's original scorer to validate the published tasks and recorded answers. In the recovery panel the first success stops the policy and a missed task receives one matched retry. In the live panel only the original A/B/C arms contribute. In the private panel the primary comparison uses the 32 tasks with a same-format method card. The Python check independently reconstructs counts, policy paths, byte differences, cost margins, missing-arm bounds and binomial planning from recorded pass flags. It uses only the standard library and can run without the build. Neither evaluator independently authenticates model identity.

V uses asymmetric regression weight 1.5 and charges 0.01 per success-state change, with one unit per thousand for adding peers. The margin over +10 is a hypothetical remaining budget. A null regression limit means no observed regressions to price. A negative limit means the fixed and change charges already exhaust any gains even with zero regression cost. Missing method-card completions are theoretical extremes. Byte totals cover injected text, excluding model and tool overhead. Only two templates contribute to the primary comparison.

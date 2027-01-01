# Study 96 · Ordered operations in candidate review

[Registered development design](https://github.com/symmetryseeker/dsh-akn-plugin/blob/c398d768de2468fcb929666ff20195e498a9c7fc/docs/study-96-plan.md) · [Historical commitment](./lock.json) · [Strict local audit](../../../packages/client/src/evidence-challenge.ts) · [Comparison of operations](../../../packages/client/src/action-effects.ts)

This is a development replay of already analyzed data. The other model is a proxy for agreement. It participated in ranking and shares a simulator. It cannot provide the independent evidence required by the local audit. No code here executes any of the archived tool calls.

## Decisions before scoring

Follow the [study 95 instructions](../trajectory/README.md) through verify.py using .work/95 with the original Git checkout. Use a clone that includes the public release commit, or fetch that revision into the same checkout. Use Python 3.12, Node 24 and the locked pnpm dependencies. Extract four source files as data with byte-preserving Git reads. Do not import them.

```sh
python -B scripts/studies/effects/catalog_source.py .work/95/public .work/96
pnpm build
node --test test/directory.test.mjs
python -B scripts/studies/effects/project.py .work/95 .work/96
node scripts/studies/effects/route.mjs .work/95 .work/96
python -B scripts/studies/effects/check_routes.py .work/95 .work/96
```

[project.py](./project.py) verifies public Git object IDs and uses Python syntax trees to read the declared assistant tools. READ and calculate are excluded from the ordered list of consequential operations. WRITE and transfer_to_human_agents are retained. Tools outside this catalog make the entire assistant plan unknown. The output contains task-local hashes of complete invocations, only for offline comparison. It checks that the projected distinct actions reproduce study 95. Keep all scratch files local.

[route.mjs](./route.mjs) uses the client comparator. Each entry of routes.json is [N,S,T,group] in study 95 order, with N rejecting any novel invocation, S requiring equal known operations and T additionally accepting fully matched changes from the other normally terminated peer without explicit assistant tool errors. Groups are 0 local, 1 unknown, 2 unchanged, 3 changed without a match, 4 changed with a match. Choices refer to archived indices. JSON commitments use compact UTF-8 with final LF. The original run used --freeze once on missing files. The default compares to the lock. [check_routes.py](./check_routes.py) reconstructs witnesses by explicit Cartesian enumeration.

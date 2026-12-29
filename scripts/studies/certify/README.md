# Study 50 · When is further feedback unnecessary?

[Locked retrospective protocol](https://github.com/symmetryseeker/dsh-akn-plugin/blob/14bf3af4c91312efc9a7c1ceeba968fc75e7d1c7/docs/study-50-plan.md) · [Derivation and findings](../../../docs/certificate-study-50.md)

Use Python 3.12 and Node 24 from the repository root with assertions enabled. Both implementations read only the public Study 49 calibration archive. No test predictions or outcomes are required.

```sh
python -B scripts/studies/certify/test_bounds.py
python -B scripts/studies/certify/replay.py
node scripts/studies/certify/verify.mjs
```

The exhaustive tests compare the formulas with every completion and policy on small finite games. The Python replay recomputes the paired bootstrap, sign test, first stopping times and all traces. The Node implementation independently reconstructs both schedules, signatures of terminal decisions and all fixed gates except the Python bootstrap interval.

In trace.json each entry is one receiver. W and A are the static and one-step policies. A queried index j means stream j modulo 5 and within-stream offset floor(j/5), starting from zero. Bit i of mask designates the peer arm for stream i. low, high and complete are integer totals in thousandths of utility. Divide by 160 to express the reported per-thousand rate. A positive certificate applies to the window only. Earlier studies used this corpus. This replay is not independent evidence of prospective benefit.

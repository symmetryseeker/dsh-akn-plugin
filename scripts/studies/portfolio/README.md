# Study 98 · Can contextual allocation beat a strong single source?

[Registration](https://github.com/symmetryseeker/dsh-akn-plugin/blob/c0bfdcbde519b35bd00a36b88038ea89838f3ceb/docs/study-98-plan.md) · [Choice commitment](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e340b1766f160e851bdc962f48990a8892f331a0/scripts/studies/portfolio/lock.json) · [Report](../../../docs/portfolio-study-98.md) · [Feasibility proof](../../../docs/portfolio-certificate.md)

Run from the repository root using Node 24, the locked pnpm installation and Python 3.12 without optimization. Only the last cross-check requires NumPy and SciPy. Never use Python's -O mode since validation relies on assertions.

## Recompute from the published data without downloading benchmark files

~~~sh
pnpm build
node --test test/portfolio-allocation.test.mjs
node scripts/studies/portfolio/repeat.mjs
python -B scripts/studies/portfolio/audit.py
python -B scripts/studies/portfolio/score.py --check
python -B scripts/studies/portfolio/limits.py --check
node scripts/studies/portfolio/limits.mjs
python -B scripts/studies/portfolio/certificate.py --check
python -B scripts/studies/portfolio/figure.py
python -B scripts/studies/portfolio/crosscheck.py
~~~

The calibration file contains one normalized loss vector for each of four receivers on each of 242 historical instances. Menu indices follow portfolioOptions in the client. Plan IDs are four times the rule index plus the attempt. The ordered rules are MWKR, MOPNR, SPT and ECT. For each test item choices.json holds the seven integer features, D and S allocations by receiver, forecast times and 16 rows ordered by receiver then rotation. Columns are D, M, F, S, B and P. Verified outcomes follow the same item order, then candidate ID. Decisions only use projected inputs. The aggregate data and lock are enough to recalculate all five tests and the exploratory bounds. Full schedule feasibility and projection verification require the inputs below.

## Rebuild the original orders and labels

Use a fresh ignored scratch folder. The following two source acquisitions and retrieval of the original commitment are the only network steps after dependency setup. Reuse the [study 97](../dispatching/) classical files if already available. The complete gen folder is acceptable. Only the 900 registered cases are included. The original run extracted those files from the same Git objects with git cat-file, checking blob identities. [Upstream license](https://github.com/SchedulingLab/jsp-instances/blob/729a14c47a1cbe6aacbd2d75bdee069e566cbd95/LICENSE).

~~~sh
git clone --no-checkout --filter=blob:none https://github.com/SchedulingLab/jsp-instances.git .work/97/files
git -C .work/97/files -c core.autocrlf=false restore --source 729a14c47a1cbe6aacbd2d75bdee069e566cbd95 --worktree -- abz ft la orb swv yn dmu ta LICENSE
git clone --no-checkout --filter=blob:none https://github.com/SchedulingLab/jsp-instances.git .work/98/files
git -C .work/98/files -c core.autocrlf=false restore --source 729a14c47a1cbe6aacbd2d75bdee069e566cbd95 --worktree -- gen LICENSE
curl -fL https://raw.githubusercontent.com/symmetryseeker/dsh-akn-plugin/e340b1766f160e851bdc962f48990a8892f331a0/scripts/studies/portfolio/lock.json -o .work/98/public-lock.json
python -B scripts/studies/portfolio/inputs.py .work/97 .work/98
node scripts/studies/portfolio/route.mjs .work/98
python -B scripts/studies/portfolio/rebuild.py .work/98
python -B scripts/studies/portfolio/grade.py .work/97 .work/98
~~~

inputs.py checks the two upstream manifests over path, space, SHA-256 and newline, with CRLF normalized to LF. route.mjs never loads test outcomes. rebuild.py independently constructs the 18,272 queues and checks all forecasts, losses and selected plan IDs. grade.py verifies the commitment and projection, then checks the original durations with both a queue simulation and the client graph implementation. During the original run the import path order was fixed before grading to resolve the local audit module ahead of study 97. Neither decisions nor their hashes changed. Initialization, freeze and publication switches are for first creation only and reject overwrites.

The limits scripts implement the [post-result diagnostic](../../../docs/study-98-limits.md) in integer arithmetic and independent JavaScript. The certificate applies to the registered 36-cell contrast against B with the same candidate universe. The 31 smallest cell ceilings bound the **full** test statistic's lower confidence endpoint. No subgroup test is performed.

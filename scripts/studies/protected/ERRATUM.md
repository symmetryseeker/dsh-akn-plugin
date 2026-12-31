# Admission audit correction

[Original registration](https://github.com/symmetryseeker/dsh-akn-plugin/commit/e3c3871337b1d6a9f953b6da92f79811cc43c83d)

The first local fit and TypeScript replay produced all predictions and trace hashes. The independent Python admission audit then stopped at its count assertion before completing a results table. It had measured an admission row against the first response O, even when the protected policy retained a changed B with zero reads. The locked design and TypeScript counts measure the incremental difference against B. The incorrect check counted these skipped rows as nonzero effects.

The one-line correction uses B in that check. The validation totals now agree for all 230 candidates. The manifest changes only the Python audit digest. The client, policies, training, data, thresholds, statistical tests and stopping rule remain unchanged. The comparison of final test utilities to O remains unchanged. The registration and the initial trace commitment can be checked with `python3 -B scripts/studies/protected/erratum.py`. Metadata hashes in replay receipts change because the revision binds the file manifest. The ordered answer and read traces must remain identical. Predictions existed when this correction was made. No additional data or fitted alternatives were introduced.

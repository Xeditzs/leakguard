# Food-trading analytics

From the LeakGuard folder, run `npm run analyze` for the 11 December 2026 sample. For an earlier reporting date, run `npm run analyze -- 2026-10-31`. The same report is available at [the analytics endpoint](http://127.0.0.1:3000/api/analytics) after `npm start`.

## Reading the report

- **Financial findings** link to the Part 2 audit evidence. The sample billing gap is ₹53,522.80. It includes ₹160 in pricing differences, ₹4,830.60 in short billing and ₹48,532.20 in unbilled dispatches. Overdue balances and duplicate postings have separate totals. Monetary fields ending in `_paise` use 100 paise per rupee.
- **Model alerts** link to the underlying invoices. The Isolation Forest uses the first 45 calendar days as its baseline and scores later invoices using pack count, distinct products and mean billed price per pack. Each alert shows its values alongside baseline medians and quartiles. Five of the 120 later invoices crossed the review threshold after training on 119 earlier invoices. Their invoice values contribute nothing to the billing-gap calculation.

Both calculations use the same database snapshot and reporting date. Model scores indicate unusual patterns. The synthetic sample has no independently labelled anomaly outcomes for estimating real-world accuracy.

## Verification

Run `npm test` for the local database and HTTP checks. The analytics integration test reconciles every finding to its audit evidence, opens each model alert’s invoice, and checks reporting-date isolation using a future-dated invoice in a temporary database copy. The verified database is SQLite. The Python worker uses the installed Anaconda interpreter on this Mac, or the interpreter selected by `LEAKGUARD_PYTHON`.

Set `LEAKGUARD_BASELINE_DAYS` (1–3650, default 45) and `LEAKGUARD_MIN_TRAIN` (2–100000, default 40) to tune screening. SQL checks run even with insufficient history. Evaluate settings against reviewed business data.

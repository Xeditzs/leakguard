# Food-trading audit API

The Express backend reads the ten Part 1 registers through SQL. It opens the populated SQLite database read-only and computes each result for the requested reporting date. The source workbook is available in [Part 1](../part1/README.md).

## Run on this Mac

From the main LeakGuard folder, run `npm start`. Open [the audit summary](http://127.0.0.1:3000/api/audit/summary) or [the rajma price finding](http://127.0.0.1:3000/api/audit/findings/rate-mismatch/L0002). The server binds to loopback by default. Press Control-C in its terminal to stop it. Node 22.14 and the existing local dependencies were used for verification.

Run `npm run audit` for the same summary in Terminal. Run `npm test` for the database and HTTP checks. The original prototype still has its own `npm run prototype:start` command.

## Findings at 11 December 2026

| Rule ID | Records | Amount under review | What the amount measures |
| --- | ---: | ---: | --- |
| rate-mismatch | 1 | ₹160.00 | Difference between agreed and billed prices on the packs billed |
| quantity-mismatch | 1 | ₹4,830.60 | Two fewer groundnut oil tins billed, valued at the agreed rate |
| unbilled-dispatch | 4 | ₹48,532.20 | Value of four uninvoiced lines on delivery note DN0017 |
| duplicate-invoice | 1 | ₹59,684.10 | Face value of the additional invoice posting |
| duplicate-payment | 1 | ₹1,32,309.70 | Face value of the additional receipt posting |
| overdue-balance | 33 | ₹22,78,209.66 | Outstanding amounts on invoices past their due dates |

These amounts measure different events. Use individual rule totals for review. A duplicate posting requires checking the supporting documents. Overdue balances are amounts due from customers.

## API

| GET endpoint | Result |
| --- | --- |
| `/api/health` | Database availability and active driver |
| `/api/audit/summary` | Counts and absolute amounts by rule, including empty rule groups |
| `/api/audit/findings` | Filter by `rule` or `customer_id`. Use `page` and `limit` for stable pagination. The maximum page size is 100. |
| `/api/audit/findings/:rule/:id` | Finding, expected and recorded amounts, calculation, and source documents |
| `/api/invoices/:id` | Posted invoice lines, contract prices, lots, dispatches and payment records |

All audit and invoice endpoints accept `as_of=YYYY-MM-DD`. The default is the sample reporting date, 2026-12-11. The date includes postings through the end of that day. An invoice first becomes overdue the day after its due date. Fields ending in `_paise` contain integers. Divide by 100 for rupees. Each finding can be addressed by its rule and source record ID.

For billing, `difference_paise` equals expected less recorded. A positive value indicates underbilling and a negative value indicates overbilling. The rate calculation uses billed packs. The quantity calculation uses the agreed rate and combines valid invoice lines for each dispatch. Together these two calculations reconcile expected to billed value even when both price and quantity differ. Summary amounts use absolute values.

A repeated invoice number for the same customer raises a duplicate candidate. For dispatch reconciliation, the earliest invoice represents that group provisionally, using the internal ID to break ties. Collections skips the entire ambiguous group until review. A repeated bank reference and amount on the same invoice raises a duplicate allocation candidate. Overdue calculations count the earliest such allocation once. Distinct bank references can settle one invoice in installments. Raw source records stay available for inspection.

## MySQL connection

The backend also has a MySQL 8+ adapter for the Part 1 import. Select it with `LEAKGUARD_DB=mysql` and supply `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD` and `MYSQL_DATABASE` as environment variables. The database default is `leakguard_food_trading`. The local MySQL server exited during initialization, so end-to-end checks used SQLite. To read another populated SQLite copy, set `LEAKGUARD_SQLITE` to its path.

## Implementation

- [findings.sql](findings.sql) defines the six rules and reporting-date logic.
- [audit.js](audit.js) supplies the rule summaries and retrieves source evidence.
- [database.js](database.js) gives each request a consistent read of the ledger.
- [app.js](app.js) exposes the API used by later parts.
- [food-audit.test.js](../tests/food-audit.test.js) checks the delivered examples and exercises split billing, overbilling, duplicate installments, dates and pagination.

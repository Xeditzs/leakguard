# LeakGuard

LeakGuard follows financial transactions for **Northbridge Foods Trading**, a fictional multi-warehouse food wholesaler. All five parts build on the same workbook records and relational keys.

## Open the local dashboard

Run `npm start` from this folder and open [the dashboard](http://127.0.0.1:3000/). For a terminal summary use `npm run audit`. See the [Part 2 guide](part2/README.md) for endpoints, sample findings and verification.

The **Download report** button exports the active ledger, reporting date and browser review notes to Excel. Follow the [demo and hosting guide](part5/README.md) for a walkthrough or a fresh installation.

## Current build

Open [the food-trading workbook](part1/Food_Trading.xlsx). The [Part 1 guide](part1/README.md) follows a ₹43,000 rice invoice from a warehouse lot to two bank receipts and documents the records, commands and audit examples.

| Part | Deliverable | Status |
| --- | --- | --- |
| 1 | Business data, Excel workbook and database | Excel and populated SQLite verified. MySQL import prepared. Live MySQL startup is blocked on this Mac in the current session. |
| 2 | Backend and SQL audit rules | Complete on SQLite. Six SQL rules and the Express API are verified. |
| 3 | [Python analytics and anomaly detection](part3/README.md) | Complete on SQLite. Analytics API and regression tests verified. |
| 4 | [Dashboard and investigations](part4/README.md) | Local dashboard, workbook imports and source evidence integrated. |
| 5 | [Integrated demo, Excel report and hosting guide](part5/README.md) | Complete locally on SQLite. Deployment files prepared. |

The earlier flour-distribution prototype, sample files and 16-module learning notes are retained for reference. Their [original overview](EARLIER_PROTOTYPE.md) describes that exploratory build. New development uses the food-trading data in `part1/` and the backend in `part2/`.

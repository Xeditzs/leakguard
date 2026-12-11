# Company workspaces

The public dashboard opens the bundled fictional ledger. To import private ledgers or share reviews, each reviewer signs in with a personal access key. Reviewers assigned the same company can access that company's imports, review notes and status history.

## Create an account

From the project root, run:

```sh
node scripts/create-access-key.mjs "Varun Flour Mill" "Reviewer 1"
```

Give the private sign-in key to that reviewer. Put the printed account entry inside a JSON array in the server environment variable `LEAKGUARD_ACCOUNTS`. Append an entry for each additional reviewer. Use the same company spelling for team members. Keep private keys out of Git. Apply the environment change, click **Sign in**, and paste the key. Removing an entry and restarting the service revokes that key. For local testing, export the variable in the terminal before running `npm start`.

## Storage and existing records

On Render, use one service instance with a persistent disk mounted at `/data`, writable by UID 1000. The Dockerfile uses `/data/workbooks`. On a native installation, set `LEAKGUARD_WORKBOOK_DIR` to a durable directory. Back up the entire directory while the service is stopped. Restore it together with the account configuration. Old uploads in the shared directory have no recorded owner. Sign in to the correct company and reimport their original files. Old guest notes on the sample are available in the original browser when signed out. Transfer desired notes explicitly to a company review.

For a custom default SQLite or MySQL database, also set `LEAKGUARD_LEDGER_COMPANY` to the owning company. Other companies and guests see the bundled sample as their default.

## Imports

Upload an Excel workbook with the ten sample register sheet names, or a ZIP with ten UTF-8 CSVs named after those registers at the ZIP root. For example, the invoice header register is `invoices.csv` and its lines are in `invoice_lines.csv`. Use sample field names. The importer accepts reordered columns, titles above the headers (up to row 20), and ISO dates. Overview and the derived invoice line total are optional. SQL calculates the totals from quantities, prices and payment records. Supplied numeric controls are reconciled. Uncached sample line multiplication is supported. Other formulas in required input fields need saved values.

The default upload limit is 16 MiB. Set `LEAKGUARD_UPLOAD_MB` from 1 to 64 to change it. The expanded ZIP limit is 60 million bytes. Uploading identical bytes twice in the same company reuses its existing ledger.

## Review a finding

Open an audit finding or a model alert, choose a status, enter a note and save. Open **Review history** to see previous revisions, authors and timestamps. Refresh to see edits from other devices. If another reviewer edited the same revision, reload before saving. Signed-out sample reviews are stored in the browser.

# LeakGuard

LeakGuard reconciles dispatches, invoices and payments for food distributors. Explore the synthetic Northbridge Foods ledger, trace six SQL audit rules to source documents, screen unusual invoices and export investigations to Excel.

## Run locally

Use Node.js 22.14+ in the 22.x series and Python 3.11–3.13. From the repository root on macOS or Linux:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
export LEAKGUARD_PYTHON="$VIRTUAL_ENV/bin/python"
npm ci
npm start
```

Open [the dashboard](http://127.0.0.1:3000/). The sample works without credentials. See [company workspace setup](docs/workspace.md) to enable private uploads and shared review history.

| Directory | Contents |
| --- | --- |
| src | Express API, SQL reconciliation, analytics, imports and report generation |
| web | Browser dashboard and investigation views |
| examples | Synthetic workbook, SQLite ledger and sample report |
| tests | Automated database, HTTP and workflow checks |

Run `npm test` for the integration suite or `npm run audit` for the sample audit summary. See the [sample ledger](examples/ledger/), [API guide](docs/api.md), [model description](docs/analytics.md) and [deployment guide](docs/demo.md).

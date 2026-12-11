# Run and demonstrate LeakGuard

## On this Mac

Open Terminal in the main `leakguard` folder and run `npm start`. Open [the dashboard](http://127.0.0.1:3000/). Keep the terminal running while using the app. Control-C stops the server.

## A three-minute demo

1. Open **Import workbook**, download the sample, then select it and choose **Validate and import**. Set the reporting date to **11 December 2026**. The workbook opens as a separate ledger.
2. On **Overview**, open **NB-0002**. Lakeview Catering received 16 sacks of rajma. The agreement says ₹2,114.60 per sack and the invoice says ₹2,104.60. The difference is ₹160. Set the case to **In review**, add a note and choose **Save review**.
3. Under **Model alerts**, open **NB-0125**. Its eight packs and one distinct product can be compared with baseline medians of 45 packs and three products. Its invoice value is shown separately from the billing gap.
4. Choose **Download report**. Open the Excel file. **Summary** shows the selected workbook and date. **Audit findings** lists the 41 rule findings and their source IDs, amounts, calculations and reviews. The two model sheets list five alerts and their baseline comparisons. **Receivables aging** groups 33 overdue invoices by age.
5. Return to **Workbooks** to switch back to the project ledger. On the sample, ₹160.00 in pricing differences, ₹4,830.60 in short billing and ₹48,532.20 in unbilled shipments reconcile to ₹53,522.80. Overdue balances total ₹22,78,209.66.

The Excel export covers the entire active ledger at the selected date, even when the screen is filtered. Investigation notes come from the current browser. Saving the Excel report captures those notes with the financial figures.

## Prepare a hosted demo

Use the project root as the build context on a Docker-capable web host. The included Dockerfile installs Node and Python dependencies and starts the same Express application. Configure the service port using `PORT` (default 3000). For a host that terminates HTTPS at its proxy, set `LEAKGUARD_PUBLIC_ORIGIN` to the exact public origin, for example `https://demo.example.com`. This lets same-origin browser imports pass validation.

Mount a persistent volume at `/data` writable by the container's node user (UID 1000). Uploaded workbooks live in `/data/workbooks`. Use one service instance for this file-backed demo. The application has one shared workspace. Use synthetic data for a public demo or put private access in front of a deployment containing company records. Browser review notes are specific to the browser and site origin.

To build and try the container on a machine with Docker, run the following from the project root.

```sh
docker build -t leakguard .
docker run --rm -p 127.0.0.1:3000:3000 -v leakguard-data:/data leakguard
```

For a native installation, use Node 22.14 or later in the 22.x series and Python 3.11–3.13. Run `npm ci`, install `requirements.txt` in a Python virtual environment and set `LEAKGUARD_PYTHON` to that environment's Python executable. Then run `npm start`. For a native host set `HOST=0.0.0.0` and set `LEAKGUARD_WORKBOOK_DIR` to its persistent uploads directory.

## Verification

Run `npm test` and `python3 part1/verify_sample.py` from the project root. The integration suite opens an exported workbook, reconciles its values with the selected imported ledger, checks saved investigation notes, and checks an empty historical cutoff. The local demo is verified on SQLite. Docker was unavailable on the development Mac, and a live MySQL connection remains unverified.

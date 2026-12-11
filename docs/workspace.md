# Audit workspace

Run `npm start` in the main LeakGuard folder and open [the dashboard](http://127.0.0.1:3000/).

- **Overview** shows the net billing difference, overdue receivables, audit findings and model alerts at the selected date. The aging chart groups outstanding balances by days past due. The ring chart shows the share of absolute billing discrepancies by rule.
- **Audit findings** supports search by buyer or document, rule and review-status filters, and pagination. Open NB-0002 to compare its agreed and billed rajma prices and trace the shipment to its lot and supplier.
- **Model alerts** shows the scored invoices. Open an alert to compare its features with the training baseline and inspect its source lines and bank receipts.
- **Workbooks** lists the project ledger and imported workbooks. Import an Excel file in the Part 1 layout, up to 8 MB. The import dialog provides a downloadable sample. Recalculate and save edited formulas in Excel before importing. Validation checks the registers, relationships and totals before making the workbook available. Uploading the same bytes again reuses the existing import.

Each imported workbook and its SQLite snapshot stay under `.runtime/workbooks/` in the project folder. Imported ledgers are independent of the original sample. The active workbook, reporting date, and investigation notes and statuses persist in this browser's local storage. Review changes do not alter the ledger or its audit totals.

The original API index is available at `/api`. Existing API clients without a workbook header continue to read the configured project database.

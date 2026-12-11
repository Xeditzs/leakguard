# Northbridge Foods Trading

LeakGuard Part 1 contains the source records for a fictional Indian food wholesaler. Open **Food_Trading.xlsx** first. Its Overview shows the ledger as entered through 11 December 2026. The nine food categories span grains, pulses, edible oils, spices, beverages, packaged foods, canned foods, sweeteners and dry fruits.

## Work through a sale

Filter the dispatch register to **D0001**. On 1 September, the Delhi warehouse dispatched 20 sacks of basmati rice to Orchard Markets. Each sack held 25 kg and the retail-chain agreement was ₹2,150 per sack. The invoice total was **₹43,000**. Search the payments sheet for **I0001** to see the two receipts of ₹21,500, posted on 6 and 10 September. The balance is zero.

| Register | What one row represents | Link to the next record |
| --- | --- | --- |
| suppliers, products, warehouses | One supplier, trade pack or distribution centre | A warehouse receipt records all three IDs |
| customers | One buyer with a channel and credit term | The dispatch and invoice carry its customer ID |
| rates | One SKU and channel price, valid for an inclusive date range | The dispatch stores the applicable rate ID |
| receipts | One received lot with its supplier bill, cost per pack and pack count | The dispatch identifies the lot |
| dispatches | One lot shipped to one buyer on one delivery note | The invoice line identifies the dispatch line |
| invoices, invoice_lines | One posted invoice and its billable lines | Internal invoice ID links lines and payments |
| payments | One receipt posting allocated to an invoice | Bank reference identifies the underlying payment |

The sample includes 24 products, 8 suppliers, 24 buyers, 3 warehouses, 144 price agreements, 72 lots, 240 delivery notes, 590 dispatch lines, 240 posted invoice records, 588 invoice lines and 235 payment postings. Rates change on 1 November. Amounts exclude tax and freight. All rates and quantities use the SKU’s stated trade pack. Figures in Excel use rupees and database money columns use integer paise (100 paise = ₹1).

## Files and commands

- **Food_Trading.xlsx** is the Excel source. Each data sheet has filterable headers on row 5. Formula columns calculate invoice amounts and Overview totals.
- **Food_Trading.sqlite3** is the populated local copy. Open it with SQLite or a database viewer.
- **schema.sql** defines the ten related tables and the invoice_balances view. The view aggregates lines and payments separately so split receipts do not multiply invoice values.
- **Food_Trading_MySQL.sql** creates a new MySQL 8+ database named `leakguard_food_trading` and imports the same workbook records. The MySQL client stops if that name is already in use. Use batch mode without the force option.
- **load.py** reads the workbook and rebuilds both database outputs. It validates relations, stock, dates, contract eligibility and totals before replacing generated files.
- **verify_sample.py** checks the original sample’s control totals, one complete trade and six exception cases.

From the part1 folder, run these commands to inspect the delivered data.

```sh
python3 verify_sample.py
sqlite3 -header -column Food_Trading.sqlite3 "SELECT * FROM invoice_balances WHERE invoice_id = 'I0001'"
```

To rebuild the snapshots after editing source values, recalculate and save the workbook in Excel, then run the command below. The Anaconda Python on this Mac includes openpyxl. If you expand the sample, extend the Overview formula ranges to cover the new records.

```sh
/opt/anaconda3/bin/python load.py --out rebuilt
```

To import on a running local MySQL instance, use a local account with database-creation privileges. The command prompts for the password.

```sh
mysql -u root -p < Food_Trading_MySQL.sql
```

## Known cases for Part 2

| Source key | Expected observation |
| --- | --- |
| NB-0001 | Two distinct bank receipts fully settle one ₹43,000 rice invoice. |
| D0002 | Sixteen rajma sacks were billed ₹10 below agreement, a ₹160 difference. |
| D0005 | Nine groundnut oil tins shipped and seven billed, a ₹4,830.60 difference. |
| NB-0004 | Two internal invoice IDs share the same commercial invoice number and dispatch lines. |
| UTR-0005 | The same bank reference and amount appear twice against one invoice. |
| I0006 | ₹84,065.05 was due on 17 September and is outstanding at the reporting date. |
| DN0017 | Four dispatch lines have no invoice lines. |

The sample’s **₹23,42,347.06** net receivable balance includes the duplicate postings. It is a ledger control total. Part 2 will use the original document IDs to investigate exceptions and distinguish posting errors from amounts due.

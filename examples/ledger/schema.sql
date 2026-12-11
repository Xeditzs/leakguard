CREATE TABLE suppliers (
  supplier_id VARCHAR(12) PRIMARY KEY, supplier_name VARCHAR(80) NOT NULL, city VARCHAR(40) NOT NULL
);
CREATE TABLE products (
  sku VARCHAR(12) PRIMARY KEY, product_name VARCHAR(80) NOT NULL, food_category VARCHAR(40) NOT NULL,
  trade_pack VARCHAR(40) NOT NULL
);
CREATE TABLE warehouses (
  warehouse_id VARCHAR(12) PRIMARY KEY, warehouse_name VARCHAR(60) NOT NULL, city VARCHAR(40) NOT NULL
);
CREATE TABLE customers (
  customer_id VARCHAR(12) PRIMARY KEY, customer_name VARCHAR(80) NOT NULL, channel VARCHAR(30) NOT NULL,
  city VARCHAR(40) NOT NULL, credit_days INTEGER NOT NULL CHECK (credit_days >= 0)
);
CREATE TABLE rates (
  rate_id VARCHAR(16) PRIMARY KEY, sku VARCHAR(12) NOT NULL, channel VARCHAR(30) NOT NULL,
  valid_from DATE NOT NULL, valid_to DATE NOT NULL, agreed_paise BIGINT NOT NULL CHECK (agreed_paise > 0),
  FOREIGN KEY (sku) REFERENCES products(sku), UNIQUE (sku, channel, valid_from), CHECK (valid_to >= valid_from)
);
CREATE TABLE receipts (
  lot_id VARCHAR(16) PRIMARY KEY, supplier_id VARCHAR(12) NOT NULL, supplier_bill VARCHAR(30) NOT NULL,
  sku VARCHAR(12) NOT NULL, warehouse_id VARCHAR(12) NOT NULL, received_on DATE NOT NULL,
  packs_received INTEGER NOT NULL CHECK (packs_received > 0), cost_paise BIGINT NOT NULL CHECK (cost_paise > 0),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id), FOREIGN KEY (sku) REFERENCES products(sku),
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(warehouse_id)
);
CREATE TABLE dispatches (
  dispatch_line_id VARCHAR(16) PRIMARY KEY, dispatch_no VARCHAR(16) NOT NULL, customer_id VARCHAR(12) NOT NULL,
  lot_id VARCHAR(16) NOT NULL, rate_id VARCHAR(16) NOT NULL, dispatched_on DATE NOT NULL,
  packs_sent INTEGER NOT NULL CHECK (packs_sent > 0),
  FOREIGN KEY (customer_id) REFERENCES customers(customer_id), FOREIGN KEY (lot_id) REFERENCES receipts(lot_id),
  FOREIGN KEY (rate_id) REFERENCES rates(rate_id)
);
CREATE TABLE invoices (
  invoice_id VARCHAR(16) PRIMARY KEY, invoice_no VARCHAR(25) NOT NULL, customer_id VARCHAR(12) NOT NULL,
  issued_on DATE NOT NULL, due_on DATE NOT NULL, FOREIGN KEY (customer_id) REFERENCES customers(customer_id),
  CHECK (due_on >= issued_on)
);
CREATE TABLE invoice_lines (
  line_id VARCHAR(16) PRIMARY KEY, invoice_id VARCHAR(16) NOT NULL, dispatch_line_id VARCHAR(16) NOT NULL,
  packs_billed INTEGER NOT NULL CHECK (packs_billed > 0), billed_rate_paise BIGINT NOT NULL CHECK (billed_rate_paise > 0),
  FOREIGN KEY (invoice_id) REFERENCES invoices(invoice_id), FOREIGN KEY (dispatch_line_id) REFERENCES dispatches(dispatch_line_id)
);
CREATE TABLE payments (
  payment_id VARCHAR(16) PRIMARY KEY, invoice_id VARCHAR(16) NOT NULL, bank_ref VARCHAR(30) NOT NULL,
  received_on DATE NOT NULL, amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  FOREIGN KEY (invoice_id) REFERENCES invoices(invoice_id)
);
CREATE INDEX by_dispatch ON invoice_lines(dispatch_line_id);
CREATE INDEX by_invoice ON invoice_lines(invoice_id);
CREATE INDEX by_payment_invoice ON payments(invoice_id);
CREATE INDEX by_invoice_number ON invoices(invoice_no);
CREATE INDEX by_bank_ref ON payments(bank_ref);

CREATE VIEW invoice_balances AS
SELECT i.invoice_id, i.invoice_no, i.customer_id, i.issued_on, i.due_on,
       b.billed_paise, COALESCE(p.paid_paise, 0) AS paid_paise,
       b.billed_paise - COALESCE(p.paid_paise, 0) AS balance_paise
FROM invoices i
JOIN (SELECT invoice_id, SUM(packs_billed * billed_rate_paise) AS billed_paise
      FROM invoice_lines GROUP BY invoice_id) b ON b.invoice_id = i.invoice_id
LEFT JOIN (SELECT invoice_id, SUM(amount_paise) AS paid_paise FROM payments GROUP BY invoice_id) p
       ON p.invoice_id = i.invoice_id;

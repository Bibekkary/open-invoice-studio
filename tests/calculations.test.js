const { test, describe, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./load-app");

const YEAR = new Date().getFullYear();
// A commonly published sample GSTIN with a valid check digit.
const SAMPLE_GSTIN = "27AAPFU0939F1ZV";
const paise = amount => Math.round(amount * 100);

let app;
beforeEach(() => { app = loadApp(); });

describe("GST calculations", () => {
  const lines = [{ quantity: 2, rate: 500, gstRate: 18 }];

  test("splits tax into CGST and SGST within one state", () => {
    const t = app.calculateInvoiceTotals(lines, "Maharashtra", "Maharashtra");
    assert.equal(t.taxable, 1000);
    assert.equal(t.cgst, 90);
    assert.equal(t.sgst, 90);
    assert.equal(t.igst, 0);
    assert.equal(t.total, 1180);
  });

  test("charges IGST between different states", () => {
    const t = app.calculateInvoiceTotals(lines, "Maharashtra", "Karnataka");
    assert.equal(t.igst, 180);
    assert.equal(t.cgst + t.sgst, 0);
    assert.equal(t.total, 1180);
  });

  test("rounded amounts always add up", () => {
    for (let cents = 1; cents <= 20000; cents += 37) {
      const t = app.calculateInvoiceTotals([
        { quantity: 3, rate: cents / 100, gstRate: 18 },
        { quantity: 1.5, rate: 99.99, gstRate: 5 }
      ], "Delhi", "Delhi");
      assert.equal(paise(t.cgst) + paise(t.sgst), paise(t.tax));
      assert.equal(paise(t.taxable) + paise(t.tax), paise(t.total));
      assert.ok(Math.abs(paise(t.cgst) - paise(t.sgst)) <= 1);
    }
  });

  test("does not assign a GST type until both states are chosen", () => {
    const t = app.calculateInvoiceTotals(lines, "Delhi", "");
    assert.equal(t.gstTypeKnown, false);
    assert.equal(t.cgst + t.sgst + t.igst, 0);
  });

  test("treats negative or invalid inputs as zero", () => {
    const line = app.normalizeLineAmounts({ quantity: -2, rate: "abc", gstRate: 18 });
    assert.equal(line.total, 0);
    assert.equal(app.roundMoney(Infinity), 0);
  });

  test("keeps stored totals for older documents without lines", () => {
    const t = app.getDocumentMoney({ taxable: 100, tax: 18.01, intraState: true });
    assert.equal(t.total, 118.01);
    assert.equal(paise(t.cgst) + paise(t.sgst), 1801);
  });

  test("turns GST off for unregistered and composition businesses", () => {
    assert.equal(app.gstCollectionEnabled(), true);
    app.AppState.taxSettings.registrationType = "Composition";
    assert.equal(app.gstCollectionEnabled(), false);
    app.AppState.taxSettings = { gstRegistered: false, registrationType: "Regular" };
    assert.equal(app.gstCollectionEnabled(), false);
  });
});

describe("GSTIN checks", () => {
  test("accepts a valid GSTIN and identifies its state", () => {
    const result = app.validateGstin(` ${SAMPLE_GSTIN.toLowerCase()} `);
    assert.equal(result.ok, true);
    assert.equal(result.gstin, SAMPLE_GSTIN);
    assert.equal(result.state, "Maharashtra");
  });

  test("allows an empty GSTIN", () => {
    assert.equal(app.validateGstin("").ok, true);
  });

  test("rejects a bad format, state code, or check digit", () => {
    assert.equal(app.validateGstin("ABC123").ok, false);
    assert.equal(app.validateGstin("99AAPFU0939F1ZV").ok, false);
    assert.equal(app.validateGstin("27AAPFU0939F1ZA").ok, false);
  });

  test("flags a GSTIN that does not match the selected state", () => {
    assert.equal(app.gstinStateMismatch(SAMPLE_GSTIN, "Maharashtra"), "");
    assert.match(app.gstinStateMismatch(SAMPLE_GSTIN, "Delhi"), /Maharashtra/);
  });
});

describe("payments", () => {
  const invoice = paid => ({
    id: "i1", number: "INV-1", date: "2026-12-01",
    lines: [{ quantity: 3, rate: 0.1, gstRate: 0 }],
    sellerState: "Delhi", buyerState: "Delhi", paid
  });

  test("reports unpaid, partially paid, and paid", () => {
    assert.equal(app.invoicePaymentStatus(invoice(0)), "Unpaid");
    assert.equal(app.invoicePaymentStatus(invoice(0.1)), "Partially Paid");
    assert.equal(app.invoicePaymentStatus(invoice(0.1 + 0.2)), "Paid");
    assert.equal(app.getInvoiceDue(invoice(0.1 + 0.2)), 0);
  });

  test("includes older received amounts in collections", () => {
    app.AppState.invoices = [{
      ...invoice(500),
      payments: [{ id: "p1", amount: 200, date: "2026-12-05" }]
    }];
    const rows = app.reportCollections();
    assert.equal(rows.length, 2);
    assert.equal(rows[1].amount, 300);
    assert.equal(rows[1].date, "2026-12-01");
  });
});

describe("document numbers and quotations", () => {
  test("continues after the highest invoice and quotation number", () => {
    assert.equal(app.nextInvoiceNumber(), `OIS-${YEAR}-0001`);
    app.AppState.invoices = [{ number: `OIS-${YEAR}-0007` }, { number: "custom" }];
    assert.equal(app.nextInvoiceNumber(), `OIS-${YEAR}-0008`);
    app.AppState.quotations = [{ number: `OIS-Q-${YEAR}-0002` }];
    assert.equal(app.nextQuotationNumber(), `OIS-Q-${YEAR}-0003`);
  });

  test("does not reuse a receipt number after its invoice is deleted", () => {
    app.AppState.invoices = [{ payments: [{ receiptNumber: `OIS-RCP-${YEAR}-0004` }] }];
    app.syncReceiptSequence();
    app.AppState.invoices = [];
    assert.equal(app.generateReceiptNumber(), `OIS-RCP-${YEAR}-0005`);
    assert.equal(app.generateReceiptNumber(), `OIS-RCP-${YEAR}-0006`);
  });

  test("expires open quotations only", () => {
    assert.equal(app.quotationStatus({ status: "Sent", validUntil: "2000-01-01" }), "Expired");
    assert.equal(app.quotationStatus({ status: "Accepted", validUntil: "2000-01-01" }), "Accepted");
    assert.equal(app.quotationStatus({}), "Draft");
  });
});

describe("storage and output safety", () => {
  test("saves and reloads records", () => {
    app.AppState.customers = [{ id: "c1", name: "Sample Co" }];
    app.saveApplicationData();
    app.AppState.customers = [];
    app.loadApplicationData();
    assert.equal(app.AppState.customers[0].name, "Sample Co");
  });

  test("falls back to empty lists when stored data is damaged", () => {
    app.store.set("openInvoiceStudio_invoices", "{broken");
    app.store.set("openInvoiceStudio_customers", '{"a":1}');
    app.loadApplicationData();
    assert.equal(app.AppState.invoices.length, 0);
    assert.equal(app.AppState.customers.length, 0);
  });

  test("escapes HTML and neutralises spreadsheet formulas", () => {
    assert.equal(app.escapeHTML(`<b a="1">&'`), "&lt;b a=&quot;1&quot;&gt;&amp;&#39;");
    assert.equal(app.csvCell("=1+1"), `"'=1+1"`);
    assert.equal(app.csvCell('A "B"'), '"A ""B"""');
  });

  test("accepts only embedded image data", () => {
    assert.equal(app.safeImageSrc("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
    assert.equal(app.safeImageSrc("javascript:alert(1)"), "");
  });
});

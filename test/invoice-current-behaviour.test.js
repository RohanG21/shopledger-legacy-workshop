const test = require('node:test');
const assert = require('node:assert/strict');

const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');
const reports = require('../lib/reports');

function orderFor(items, coupon) {
  const billed = pricing.computeTotals(items, coupon || '');
  return {
    id: 41,
    date: '2026-11-29',
    customer: 'In-memory customer',
    paymentMode: 'cash',
    status: 'completed',
    items: items,
    coupon: coupon || '',
    subtotal: billed.subtotal,
    discount: billed.discount,
    tax: billed.tax,
    total: billed.total
  };
}

test('Invoice matches the GST and total used to bill the order', function () {
  const order = orderFor([
    { id: 1, name: 'Rice', hsn: '1006', price: 640, qty: 2 },
    { id: 2, name: 'Tea', hsn: '0902', price: 100, qty: 1 }
  ], 'WELCOME');
  const billed = pricing.computeTotals(order.items, order.coupon);
  const shown = invoice.computeInvoiceFigures(order);

  assert.equal(shown.discount, billed.discount);
  assert.equal(shown.tax, billed.tax);
  assert.equal(shown.cgst, billed.cgst);
  assert.equal(shown.sgst, billed.sgst);
  assert.equal(shown.total, billed.total);
  assert.deepEqual(shown.rows.map(function (row) {
    return { gstPercent: row.gstPercent, lineTax: row.lineTax };
  }), billed.lines.map(function (line) {
    return { gstPercent: line.gstPercent, lineTax: line.tax };
  }));
});

test('invoice uses the HSN GST slab applied when the order was billed', function () {
  const order = orderFor([{ id: 1, name: 'Rice', hsn: '1006', price: 100, qty: 2 }]);
  const billed = pricing.computeTotals(order.items, '');
  const shown = invoice.computeInvoiceFigures(order);

  assert.equal(billed.tax, 10);
  assert.equal(billed.total, 210);
  assert.equal(shown.tax, 10);
  assert.equal(shown.total, 210);
});

test('invoice uses the same coupon cap and post-discount taxable amount as billing', function () {
  const order = orderFor([{ id: 2, name: 'Tea', hsn: '0902', price: 100, qty: 20 }], 'SAVE10');
  const billed = pricing.computeTotals(order.items, 'SAVE10');
  const shown = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { discount: billed.discount, tax: billed.tax, total: billed.total },
    { discount: 150, tax: 333, total: 2183 }
  );
  assert.deepEqual(
    { discount: shown.discount, tax: shown.tax, total: shown.total },
    { discount: 150, tax: 333, total: 2183 }
  );
});

test('invoice honors decimal gstRate values in the same way as billing', function () {
  const order = orderFor([{ id: 3, name: 'Oil', hsn: '1512', gstRate: 0.05, price: 100, qty: 1 }]);
  const shown = invoice.computeInvoiceFigures(order);

  assert.equal(pricing.computeTotals(order.items, '').tax, 5);
  assert.equal(shown.rows[0].gstPercent, 5);
  assert.equal(shown.tax, 5);
  assert.equal(shown.total, 105);
});

test('invoice CGST and SGST use the same rounded split as billing', function () {
  const shown = invoice.computeInvoiceFigures({
    items: [{ name: 'Small item', price: 0.05, qty: 1, gstRate: 10 }]
  });

  assert.equal(shown.tax, 0.01);
  assert.equal(shown.cgst, 0.01);
  assert.equal(shown.sgst, 0);
});

test('GST reconciliation matches invoices recomputed from the billed order lines', function () {
  const order = orderFor([{ id: 4, name: 'Dal', hsn: '0713', price: 100, qty: 1 }]);
  const reconciliation = reports.getGstReconciliation({ orders: [order] });

  assert.equal(reconciliation.totalChecked, 1);
  assert.equal(reconciliation.mismatchCount, 0);
  assert.deepEqual(
    {
      ledgerTax: reconciliation.rows[0].ledgerTax,
      invoiceTax: reconciliation.rows[0].invoiceTax,
      ledgerTotal: reconciliation.rows[0].ledgerTotal,
      invoiceTotal: reconciliation.rows[0].invoiceTotal,
      delta: reconciliation.rows[0].delta,
      matched: reconciliation.rows[0].matched
    },
    { ledgerTax: 5, invoiceTax: 5, ledgerTotal: 105, invoiceTotal: 105, delta: 0, matched: true }
  );
});

test('rendered invoice shows the billed total without a reconciliation warning', function () {
  const order = orderFor([{ id: 5, name: '<Rice & grain>', hsn: '1006', price: 100, qty: 1 }]);
  const html = invoice.render(order);

  assert.match(html, /Invoice Total<\/td><td class="r">₹105\.00/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
  assert.match(html, /&lt;Rice &amp; grain&gt;/);
});

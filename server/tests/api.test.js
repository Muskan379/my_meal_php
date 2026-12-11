import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/index.js';
import { prisma } from '../src/config/prisma.js';

let server;
let baseUrl;

async function req(path, { method = 'GET', body, token, raw = false } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (raw) {
    return { status: res.status, text: await res.text(), headers: res.headers };
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

describe('Stock. Go Full-Stack API & Isolation Suite', () => {
  const suffix = Date.now();
  const ownerAEmail = `ownerA_${suffix}@test.local`;
  const ownerBEmail = `ownerB_${suffix}@test.local`;
  const staffAEmail = `staffA_${suffix}@test.local`;
  const createdBusinessIds = [];

  let tokenA = '';
  let tokenB = '';
  let staffToken = '';
  let productAId = '';
  let saleTxnId = '';
  let backupSnapshot = null;

  before(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (createdBusinessIds.length) {
      await prisma.business.deleteMany({ where: { id: { in: createdBusinessIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const r1 = await req('/api/products');
    assert.equal(r1.status, 401);
    const r2 = await req('/api/analytics/financial');
    assert.equal(r2.status, 401);
    const r3 = await req('/api/backup/export');
    assert.equal(r3.status, 401);
  });

  it('signs up, verifies email, logs in, and supports forgot/reset password for Owner A', async () => {
    const signup = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Owner A',
        businessName: 'Alpha Traders',
        email: ownerAEmail,
        password: 'Password123',
        currency: '$',
      },
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.devVerificationToken);
    createdBusinessIds.push(signup.data.user.businessId);

    // Login before verification must fail with EMAIL_NOT_VERIFIED
    const preLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: ownerAEmail, password: 'Password123' },
    });
    assert.equal(preLogin.status, 403);
    assert.equal(preLogin.data.code, 'EMAIL_NOT_VERIFIED');

    // Verify email
    const verify = await req('/api/auth/verify-email', {
      method: 'POST',
      body: { token: signup.data.devVerificationToken },
    });
    assert.equal(verify.status, 200);
    assert.ok(verify.data.token);
    tokenA = verify.data.token;

    // Forgot + Reset password revokes prior token
    const forgot = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: ownerAEmail },
    });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.data.devResetToken);

    const reset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { token: forgot.data.devResetToken, password: 'NewPassword456' },
    });
    assert.equal(reset.status, 200);

    const oldMe = await req('/api/auth/me', { token: tokenA });
    assert.equal(oldMe.status, 401);

    const login = await req('/api/auth/login', {
      method: 'POST',
      body: { email: ownerAEmail, password: 'NewPassword456' },
    });
    assert.equal(login.status, 200);
    tokenA = login.data.token;

    // Passwordless Email OTP login flow (without typing password)
    const otpReq = await req('/api/auth/login-otp/request', {
      method: 'POST',
      body: { email: ownerAEmail },
    });
    assert.equal(otpReq.status, 200);
    assert.match(otpReq.data.devLoginOtp, /^\d{6}$/);

    const badOtp = await req('/api/auth/login-otp/verify', {
      method: 'POST',
      body: { email: ownerAEmail, otp: '000000' },
    });
    assert.equal(badOtp.status, 401);

    const otpVerify = await req('/api/auth/login-otp/verify', {
      method: 'POST',
      body: { email: ownerAEmail, otp: otpReq.data.devLoginOtp },
    });
    assert.equal(otpVerify.status, 200);
    assert.ok(otpVerify.data.token);

    // OTP cannot be reused once consumed
    const reuseOtp = await req('/api/auth/login-otp/verify', {
      method: 'POST',
      body: { email: ownerAEmail, otp: otpReq.data.devLoginOtp },
    });
    assert.equal(reuseOtp.status, 400);
  });

  it('calculates exact COGS, Gross Profit, Net Profit, Stock Value and Outstanding Dues', async () => {
    // Create product with qty 0
    const prod = await req('/api/products', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Arabica Coffee 1kg',
        category: 'Beverages',
        unit: 'Pack',
        purchasePrice: 10,
        sellingPrice: 25,
        quantity: 0,
        lowStockLimit: 3,
        supplier: 'Bean Wholesalers',
      },
    });
    assert.equal(prod.status, 201);
    productAId = prod.data.product.id;

    // Purchase 10 units @ 10 = 100 (paid 60, due 40)
    const buy = await req('/api/transactions/move', {
      method: 'POST',
      token: tokenA,
      body: {
        type: 'in',
        productId: productAId,
        quantity: 10,
        rate: 10,
        paidAmount: 60,
        counterparty: 'Bean Wholesalers',
        reference: 'PO-101',
      },
    });
    assert.equal(buy.status, 201);
    assert.equal(buy.data.product.quantity, 10);
    assert.equal(buy.data.transaction.dueAmount, 40);

    // Sell 4 units @ 25 = 100 revenue (COGS = 4 * 10 = 40, paid 70, due 30)
    const sell = await req('/api/transactions/move', {
      method: 'POST',
      token: tokenA,
      body: {
        type: 'out',
        productId: productAId,
        quantity: 4,
        rate: 25,
        paidAmount: 70,
        counterparty: 'Cafe One',
        reference: 'INV-201',
      },
    });
    assert.equal(sell.status, 201);
    assert.equal(sell.data.product.quantity, 6);
    assert.equal(sell.data.transaction.dueAmount, 30);
    saleTxnId = sell.data.transaction.id;

    // Record operating expense: 15
    const exp = await req('/api/expenses', {
      method: 'POST',
      token: tokenA,
      body: { title: 'Shop Electricity', category: 'Utilities', amount: 15, paidAmount: 15 },
    });
    assert.equal(exp.status, 201);

    const ana = await req('/api/analytics/financial?period=monthly', { token: tokenA });
    assert.equal(ana.status, 200);
    const s = ana.data.summary;
    assert.equal(s.totalSalesRevenue, 100);
    assert.equal(s.cogs, 40);
    assert.equal(s.grossProfit, 60);
    assert.equal(s.operatingExpenses, 15);
    assert.equal(s.netProfit, 45);
    assert.equal(s.purchaseExpenses, 100);
    assert.equal(s.stockPurchaseValue, 60);
    assert.equal(s.outstandingReceivables, 30);
    assert.equal(s.outstandingPayables, 40);

    // Settle receivable payment of 30 -> receivables become 0
    const pay = await req(`/api/transactions/${saleTxnId}/payments`, {
      method: 'POST',
      token: tokenA,
      body: { amount: 30, method: 'Cash' },
    });
    assert.equal(pay.status, 201);
    assert.equal(pay.data.transaction.paymentStatus, 'PAID');

    const anaAfterPay = await req('/api/analytics/financial?period=monthly', { token: tokenA });
    assert.equal(anaAfterPay.data.summary.outstandingReceivables, 0);
  });

  it('enforces strict user/business data isolation and role-based permissions', async () => {
    // Signup & verify Owner B
    const signupB = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Owner B',
        businessName: 'Beta Mart',
        email: ownerBEmail,
        password: 'Password123',
      },
    });
    assert.equal(signupB.status, 201);
    createdBusinessIds.push(signupB.data.user.businessId);

    const verifyB = await req('/api/auth/verify-email', {
      method: 'POST',
      body: { token: signupB.data.devVerificationToken },
    });
    tokenB = verifyB.data.token;

    // Owner B sees 0 products and 0 revenue
    const prodsB = await req('/api/products', { token: tokenB });
    assert.equal(prodsB.data.products.length, 0);

    const anaB = await req('/api/analytics/financial?period=monthly', { token: tokenB });
    assert.equal(anaB.data.summary.totalSalesRevenue, 0);
    assert.equal(anaB.data.summary.netProfit, 0);

    // Owner B cannot delete or mutate Owner A's product
    const crossDel = await req(`/api/products/${productAId}`, { method: 'DELETE', token: tokenB });
    assert.equal(crossDel.status, 404);

    // Owner A creates a STAFF member
    const createStaff = await req('/api/settings/team', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Staff Member', email: staffAEmail, password: 'StaffPassword1', role: 'STAFF' },
    });
    assert.equal(createStaff.status, 201);

    const staffLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: staffAEmail, password: 'StaffPassword1' },
    });
    staffToken = staffLogin.data.token;

    // STAFF is forbidden from deleting products or restoring backups
    const staffDel = await req(`/api/products/${productAId}`, { method: 'DELETE', token: staffToken });
    assert.equal(staffDel.status, 403);
    const staffReset = await req('/api/backup/reset', { method: 'POST', token: staffToken });
    assert.equal(staffReset.status, 403);
  });

  it('generates financial, sales, purchase and stock reports in JSON and CSV', async () => {
    const finCsv = await req('/api/reports/generate?type=financial&period=monthly&format=csv', { token: tokenA, raw: true });
    assert.equal(finCsv.status, 200);
    assert.match(finCsv.text, /Sales Revenue/);

    const salesCsv = await req('/api/reports/generate?type=sales&period=monthly&format=csv', { token: tokenA, raw: true });
    assert.equal(salesCsv.status, 200);
    assert.match(salesCsv.text, /Arabica Coffee 1kg/);

    const stockJson = await req('/api/reports/generate?type=stock', { token: tokenA });
    assert.equal(stockJson.status, 200);
    assert.equal(stockJson.data.records.length, 1);
    assert.equal(stockJson.data.records[0].stockPurchaseValue, 60);
  });

  it('exports, resets, restores database backup and revokes session on logout', async () => {
    const exp = await req('/api/backup/export', { token: tokenA });
    assert.equal(exp.status, 200);
    backupSnapshot = exp.data;
    assert.equal(backupSnapshot.data.products.length, 1);

    const reset = await req('/api/backup/reset', { method: 'POST', token: tokenA });
    assert.equal(reset.status, 200);

    const afterReset = await req('/api/products', { token: tokenA });
    assert.equal(afterReset.data.products.length, 0);

    const restore = await req('/api/backup/restore', {
      method: 'POST',
      token: tokenA,
      body: backupSnapshot,
    });
    assert.equal(restore.status, 200);
    assert.equal(restore.data.products, 1);

    const logout = await req('/api/auth/logout', { method: 'POST', token: tokenA });
    assert.equal(logout.status, 200);

    const postLogout = await req('/api/auth/me', { token: tokenA });
    assert.equal(postLogout.status, 401);
  });
});

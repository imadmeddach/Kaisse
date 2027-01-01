import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../db/connection.js';
import { seedDatabase } from '../db/seed.js';
import { createApp } from '../app.js';

let server: http.Server;
let baseUrl: string;
const db = openDatabase(':memory:');

async function req(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('Kaiss POS API, Passation, Charges & Anti-Cheat Audit', () => {
  before(async () => {
    seedDatabase(db);
    const app = createApp(db);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}/api`;
        resolve();
      });
    });
  });

  after(() => {
    server.close();
    db.close();
  });

  it('authenticates cashier & manager via PIN and enforces RBAC', async () => {
    const cashierLogin = await req('/auth/pin-login', {
      method: 'POST',
      body: { pin: '2222' },
    });
    assert.equal(cashierLogin.status, 200);
    assert.equal(cashierLogin.data.user.role, 'cashier');

    // Cashier blocked from audit logs and order history
    assert.equal((await req('/audit-logs', { token: cashierLogin.data.token })).status, 403);
    assert.equal((await req('/orders', { token: cashierLogin.data.token })).status, 403);

    const mgrLogin = await req('/auth/pin-login', {
      method: 'POST',
      body: { pin: '1111' },
    });
    assert.equal(mgrLogin.status, 200);
    assert.equal(mgrLogin.data.user.role, 'manager');

    // Manager cannot create another manager
    const mgrCreateMgr = await req('/users', {
      method: 'POST',
      token: mgrLogin.data.token,
      body: { fullName: 'Test', username: 'm2', role: 'manager', pin: '5555' },
    });
    assert.equal(mgrCreateMgr.status, 403);
  });

  it('enforces blind cashier passation, charges toggle, X/Z restriction, and passation fond de caisse lock', async () => {
    const cashier = (
      await req('/auth/pin-login', { method: 'POST', body: { pin: '2222' } })
    ).data;
    const manager = (
      await req('/auth/pin-login', { method: 'POST', body: { pin: '1111' } })
    ).data;

    // Open shift #1 with 200.00 DH (20000 cents)
    const openRes = await req('/shifts/open', {
      method: 'POST',
      token: cashier.token,
      body: { openingCashCents: 20000 },
    });
    assert.equal(openRes.status, 201);
    const shiftId = openRes.data.shift.id;

    // Cashier cannot see totals in /shifts/current, nor X-report, nor Z-close
    const curCashier = await req('/shifts/current', { token: cashier.token });
    assert.equal(curCashier.data.totals, undefined);
    assert.equal((await req(`/shifts/${shiftId}/x-report`, { token: cashier.token })).status, 403);
    assert.equal(
      (
        await req(`/shifts/${shiftId}/close`, {
          method: 'POST',
          token: cashier.token,
          body: { countedCashCents: 20000 },
        })
      ).status,
      403,
    );

    // Charges disabled for cashier by default -> 403
    const chargeTypes = (await req('/charges/types', { token: cashier.token })).data.types;
    assert.ok(chargeTypes.some((t: { name: string }) => t.name === 'Gaz'));
    assert.ok(chargeTypes.some((t: { name: string }) => t.name === 'Électricité'));

    const chargeDenied = await req('/charges', {
      method: 'POST',
      token: cashier.token,
      body: { chargeTypeId: chargeTypes[0].id, amountCents: 3000 },
    });
    assert.equal(chargeDenied.status, 403);

    // Admin/Manager enables cashier_can_add_charges -> cashier can add Gaz (3000 cents)
    await req('/settings', {
      method: 'PUT',
      token: manager.token,
      body: { cashierCanAddCharges: 1 },
    });
    const chargeOk = await req('/charges', {
      method: 'POST',
      token: cashier.token,
      body: { chargeTypeId: chargeTypes[0].id, amountCents: 3000, note: 'Bouteille gaz' },
    });
    assert.equal(chargeOk.status, 201);

    // Order #1 (Cash)
    const prods = (await req('/menu/products', { token: cashier.token })).data.products;
    const espresso = prods[0]; // 1200 cents
    const ord1 = await req('/orders', {
      method: 'POST',
      token: cashier.token,
      body: {
        shiftId,
        items: [{ productId: espresso.id, quantity: 2 }],
        paymentMethod: 'cash',
        cashPaidCents: 5000,
      },
    });
    assert.equal(ord1.status, 201);
    assert.equal(ord1.data.order.receipt_number, 1);

    // Cashier reports error by receipt number WITH Manager PIN -> 201 refund
    const errOk = await req('/orders/report-error', {
      method: 'POST',
      token: cashier.token,
      body: {
        receiptNumber: 1,
        errorType: 'Erreur de saisie (article ou quantité)',
        overridePin: '1111',
      },
    });
    assert.equal(errOk.status, 201);
    assert.equal(errOk.data.order.order_type, 'refund');

    // Cashier performs Passation (expected cash = 20000 + 2400 - 3000 - 2400 = 17000)
    // Passation response MUST NOT expose expected_cash_cents or difference_cents
    const passRes = await req(`/shifts/${shiftId}/passation`, {
      method: 'POST',
      token: cashier.token,
      body: { countedCashCents: 16500 },
    });
    assert.equal(passRes.status, 200);
    assert.equal(passRes.data.handedOverCashCents, 16500);
    assert.equal(passRes.data.expected_cash_cents, undefined);
    assert.equal(passRes.data.difference_cents, undefined);

    // Next cashier shift automatically locks opening_cash_cents to 16500 even if they send 0!
    const open2 = await req('/shifts/open', {
      method: 'POST',
      token: cashier.token,
      body: { openingCashCents: 0 },
    });
    assert.equal(open2.status, 201);
    assert.equal(open2.data.shift.opening_cash_cents, 16500);

    // Manager closes shift #2 (Clôturage Z) with difference and NO mandatory comment
    const closeRes = await req(`/shifts/${open2.data.shift.id}/close`, {
      method: 'POST',
      token: manager.token,
      body: { countedCashCents: 14000 },
    });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.data.shift.status, 'closed');
    assert.equal(closeRes.data.shift.close_type, 'cloture');
    assert.equal(closeRes.data.shift.difference_cents, -2500);

    // Verify hash chain integrity across all orders & shifts
    const integrity = await req('/integrity/verify', { token: manager.token });
    assert.equal(integrity.status, 200);
    assert.equal(integrity.data.valid, true);
    assert.equal(integrity.data.checkedOrders, 2);
    assert.equal(integrity.data.checkedShifts, 2);
  });

  it('enforces SQLite immutability triggers on orders, shifts, and charges', () => {
    assert.throws(() => {
      db.prepare('DELETE FROM orders WHERE receipt_number = 1').run();
    }, /immutable/i);

    assert.throws(() => {
      db.prepare('UPDATE orders SET total_cents = 99999 WHERE receipt_number = 1').run();
    }, /immutable/i);

    assert.throws(() => {
      db.prepare("UPDATE shifts SET counted_cash_cents = 0 WHERE status = 'closed'").run();
    }, /locked/i);

    assert.throws(() => {
      db.prepare('DELETE FROM charges').run();
    }, /immutable/i);
  });
});

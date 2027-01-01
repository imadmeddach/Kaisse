import { hashSecret } from './crypto';

let seeded = false;

export async function ensureSeeded(db: D1Database): Promise<void> {
  if (seeded) return;

  const settingsRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM store_settings')
    .first<{ cnt: number }>();

  if (!settingsRow || settingsRow.cnt === 0) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO store_settings (
          id, store_name, currency, locale, max_shifts_per_day,
          blind_closing, max_cash_diff_cents, max_cashier_discount_pct,
          direct_checkout, cashier_can_add_charges, receipt_footer
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        'Café Kaiss',
        'DH',
        'fr',
        2,
        1,
        1000,
        0,
        0,
        0,
        'Merci de votre visite ! À bientôt.',
      )
      .run();
  }

  const usersRow = await db.prepare('SELECT COUNT(*) AS cnt FROM users').first<{ cnt: number }>();
  if (!usersRow || usersRow.cnt === 0) {
    const ownerPass = await hashSecret('admin123');
    const ownerPin = await hashSecret('0000');
    const mgrPass = await hashSecret('manager123');
    const mgrPin = await hashSecret('1111');
    const cashPin = await hashSecret('2222');

    await db.batch([
      db
        .prepare(
          `INSERT INTO users (full_name, username, role, password_hash, pin_hash, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`,
        )
        .bind('Propriétaire', 'owner', 'owner', ownerPass, ownerPin),
      db
        .prepare(
          `INSERT INTO users (full_name, username, role, password_hash, pin_hash, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`,
        )
        .bind('Responsable', 'manager', 'manager', mgrPass, mgrPin),
      db
        .prepare(
          `INSERT INTO users (full_name, username, role, password_hash, pin_hash, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`,
        )
        .bind('Caissier 1', 'caissier1', 'cashier', null, cashPin),
    ]);
  }

  const catRow = await db.prepare('SELECT COUNT(*) AS cnt FROM categories').first<{ cnt: number }>();
  if (!catRow || catRow.cnt === 0) {
    const c1 = (
      await db
        .prepare('INSERT INTO categories (name, color, sort_order, is_active) VALUES (?, ?, ?, 1)')
        .bind('Boissons Chaudes', '#D97706', 1)
        .run()
    ).meta.last_row_id;
    const c2 = (
      await db
        .prepare('INSERT INTO categories (name, color, sort_order, is_active) VALUES (?, ?, ?, 1)')
        .bind('Boissons Froides', '#2563EB', 2)
        .run()
    ).meta.last_row_id;
    const c3 = (
      await db
        .prepare('INSERT INTO categories (name, color, sort_order, is_active) VALUES (?, ?, ?, 1)')
        .bind('Viennoiseries', '#059669', 3)
        .run()
    ).meta.last_row_id;
    const c4 = (
      await db
        .prepare('INSERT INTO categories (name, color, sort_order, is_active) VALUES (?, ?, ?, 1)')
        .bind('Snacks & Salés', '#7C3AED', 4)
        .run()
    ).meta.last_row_id;

    const pStmt = db.prepare(
      'INSERT INTO products (category_id, name, sku, price_cents, is_active) VALUES (?, ?, ?, ?, 1)',
    );
    await db.batch([
      pStmt.bind(c1, 'Espresso', 'BC-01', 1200),
      pStmt.bind(c1, 'Café Crème', 'BC-02', 1500),
      pStmt.bind(c1, 'Cappuccino', 'BC-03', 1800),
      pStmt.bind(c1, 'Thé à la Menthe', 'BC-04', 1200),
      pStmt.bind(c1, 'Chocolat Chaud', 'BC-05', 2000),
      pStmt.bind(c2, 'Jus d’Orange Frais', 'BF-01', 2000),
      pStmt.bind(c2, 'Eau Minérale 50cl', 'BF-02', 600),
      pStmt.bind(c2, 'Soda Canette', 'BF-03', 1000),
      pStmt.bind(c2, 'Café Glacé', 'BF-04', 2200),
      pStmt.bind(c3, 'Croissant Beurre', 'VN-01', 800),
      pStmt.bind(c3, 'Pain au Chocolat', 'VN-02', 900),
      pStmt.bind(c3, 'Msemen Miel', 'VN-03', 1000),
      pStmt.bind(c4, 'Panini Poulet', 'SN-01', 3500),
      pStmt.bind(c4, 'Sandwich Thon', 'SN-02', 2800),
      pStmt.bind(c4, 'Quiche Lorraine', 'SN-03', 2500),
    ]);
  }

  const ctRow = await db.prepare('SELECT COUNT(*) AS cnt FROM charge_types').first<{ cnt: number }>();
  if (!ctRow || ctRow.cnt === 0) {
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO charge_types (name, is_active) VALUES (?, 1)').bind('Gaz'),
      db.prepare('INSERT OR IGNORE INTO charge_types (name, is_active) VALUES (?, 1)').bind('Électricité'),
    ]);
  }

  seeded = true;
}

import type { DatabaseSync } from 'node:sqlite';
import { hashSecret } from '../utils/crypto.js';

export function seedDatabase(db: DatabaseSync): void {
  const settingsCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM store_settings')
    .get() as { cnt: number };

  if (settingsCount.cnt === 0) {
    db.prepare(
      `INSERT INTO store_settings (
        id, store_name, currency, locale, max_shifts_per_day,
        blind_closing, max_cash_diff_cents, max_cashier_discount_pct, receipt_footer
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'Café Kaiss',
      'DH',
      'fr',
      2,
      1,
      1000,
      0,
      'Merci de votre visite ! À bientôt.',
    );
  }

  const usersCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM users')
    .get() as { cnt: number };

  if (usersCount.cnt === 0) {
    const insertUser = db.prepare(
      `INSERT INTO users (full_name, username, role, password_hash, pin_hash, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`,
    );
    insertUser.run(
      'Propriétaire',
      'owner',
      'owner',
      hashSecret('admin123'),
      hashSecret('0000'),
    );
    insertUser.run(
      'Responsable',
      'manager',
      'manager',
      hashSecret('manager123'),
      hashSecret('1111'),
    );
    insertUser.run(
      'Caissier 1',
      'caissier1',
      'cashier',
      null,
      hashSecret('2222'),
    );
  }

  const catCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM categories')
    .get() as { cnt: number };

  if (catCount.cnt === 0) {
    const insertCat = db.prepare(
      `INSERT INTO categories (name, color, sort_order, is_active) VALUES (?, ?, ?, 1)`,
    );
    const c1 = insertCat.run('Boissons Chaudes', '#D97706', 1).lastInsertRowid as number;
    const c2 = insertCat.run('Boissons Froides', '#2563EB', 2).lastInsertRowid as number;
    const c3 = insertCat.run('Viennoiseries', '#059669', 3).lastInsertRowid as number;
    const c4 = insertCat.run('Snacks & Salés', '#7C3AED', 4).lastInsertRowid as number;

    const insertProd = db.prepare(
      `INSERT INTO products (category_id, name, sku, price_cents, is_active) VALUES (?, ?, ?, ?, 1)`,
    );
    // Boissons Chaudes
    insertProd.run(c1, 'Espresso', 'BC-01', 1200);
    insertProd.run(c1, 'Café Crème', 'BC-02', 1500);
    insertProd.run(c1, 'Cappuccino', 'BC-03', 1800);
    insertProd.run(c1, 'Thé à la Menthe', 'BC-04', 1200);
    insertProd.run(c1, 'Chocolat Chaud', 'BC-05', 2000);
    // Boissons Froides
    insertProd.run(c2, 'Jus d’Orange Frais', 'BF-01', 2000);
    insertProd.run(c2, 'Eau Minérale 50cl', 'BF-02', 600);
    insertProd.run(c2, 'Soda Canette', 'BF-03', 1000);
    insertProd.run(c2, 'Café Glacé', 'BF-04', 2200);
    // Viennoiseries
    insertProd.run(c3, 'Croissant Beurre', 'VN-01', 800);
    insertProd.run(c3, 'Pain au Chocolat', 'VN-02', 900);
    insertProd.run(c3, 'Msemen Miel', 'VN-03', 1000);
    // Snacks & Salés
    insertProd.run(c4, 'Panini Poulet', 'SN-01', 3500);
    insertProd.run(c4, 'Sandwich Thon', 'SN-02', 2800);
    insertProd.run(c4, 'Quiche Lorraine', 'SN-03', 2500);
  }

  const chargeTypeCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM charge_types')
    .get() as { cnt: number };
  if (chargeTypeCount.cnt === 0) {
    const insertChargeType = db.prepare('INSERT INTO charge_types (name, is_active) VALUES (?, 1)');
    insertChargeType.run('Gaz');
    insertChargeType.run('Électricité');
  }
}

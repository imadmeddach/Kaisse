import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createAuthRouter } from './routes/auth.js';
import { createShiftsRouter } from './routes/shifts.js';
import { createOrdersRouter } from './routes/orders.js';
import { createMenuRouter } from './routes/menu.js';
import { createCustomersRouter } from './routes/customers.js';
import { createUsersRouter } from './routes/users.js';
import { createChargesRouter } from './routes/charges.js';
import { createGovernanceRouter } from './routes/governance.js';

export function createApp(db: DatabaseSync) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'kaiss-local-api' });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/shifts', createShiftsRouter(db));
  app.use('/api/orders', createOrdersRouter(db));
  app.use('/api/menu', createMenuRouter(db));
  app.use('/api/customers', createCustomersRouter(db));
  app.use('/api/users', createUsersRouter(db));
  app.use('/api/charges', createChargesRouter(db));
  app.use('/api', createGovernanceRouter(db));

  // Serve built frontend in production (for Cloudflare Tunnel / single-port access)
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

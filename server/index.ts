import { openDatabase } from './db/connection.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';

const PORT = Number(process.env.KAISS_PORT ?? 4321);
const HOST = process.env.KAISS_HOST ?? '127.0.0.1';

const db = openDatabase();
seedDatabase(db);

const app = createApp(db);
app.listen(PORT, HOST, () => {
  console.log(`[Kaiss API] Serveur démarré sur http://${HOST}:${PORT}`);
});

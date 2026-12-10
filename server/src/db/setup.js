// npm run db:setup → veritabanı yoksa oluşturur ve bekleyen migration'ları uygular.
import { config } from '../config.js';
import { ensureDatabase } from './admin.js';
import { dataSource } from './dataSource.js';

const created = await ensureDatabase(config.db.database);
console.log(created ? `Database created: ${config.db.database}` : `Database exist: ${config.db.database}`);

await dataSource.initialize();
const applied = await dataSource.runMigrations({ transaction: 'each' });
console.log(applied.length ? `Applied migrations: ${applied.map((m) => m.name).join(', ')}` : 'No pending migrations.');
await dataSource.destroy();

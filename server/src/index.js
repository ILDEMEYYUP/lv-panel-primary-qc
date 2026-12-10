import { createApp } from './app.js';
import { config } from './config.js';
import { dataSource } from './db/dataSource.js';

try {
  await dataSource.initialize();
} catch (err) {
  console.error(`Unable to connect to the database (${config.db.host}:${config.db.port}/${config.db.database}): ${err.message}`);
  console.error('Make sure the Docker service is running and that the “npm run db:setup” command has been executed.');
  process.exit(1);
}

if (await dataSource.showMigrations()) {
  console.warn('Warning: There are unapplied migrations. Run “npm run migration:run”.');
}

createApp().listen(config.port, () => {
  console.log(`The Server is running at  http://localhost:${config.port} `);
});

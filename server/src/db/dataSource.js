import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { config } from '../config.js';
import { Device } from './entities/Device.js';
import { DeviceEdit } from './entities/DeviceEdit.js';
import { DeviceField } from './entities/DeviceField.js';
import { Image } from './entities/Image.js';
import { ImageField } from './entities/ImageField.js';
import { Order } from './entities/Order.js';
import { Panel } from './entities/Panel.js';

const dbDir = path.dirname(fileURLToPath(import.meta.url));

// Şema her zaman entity'lerden üretilen migration'larla değişir (code first);
// synchronize kapalı, veritabanına elle tablo açılmaz.
export const dataSource = new DataSource({
  type: 'mssql',
  host: config.db.host,
  port: config.db.port,
  username: config.db.user,
  password: config.db.password,
  database: config.db.database,
  // Times are UTC both ways: SQL Server's getdate() defaults (the container runs on UTC) and the dates the
  // server writes (reviewedAt, editedAt) read back as the same instants. TypeORM's default (false) took the
  // stored values as local time, so every getdate() value showed three hours early in Turkey.
  options: { trustServerCertificate: config.db.trustServerCertificate, useUTC: true },
  entities: [Order, Panel, Device, DeviceField, DeviceEdit, Image, ImageField],
  migrations: [path.join(dbDir, 'migrations', '*.js')],
  synchronize: false,
  logging: config.db.logging,
});

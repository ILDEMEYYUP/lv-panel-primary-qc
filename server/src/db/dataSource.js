import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import { config } from '../config.js';
import { Device } from './entities/Device.js';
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
  options: { trustServerCertificate: config.db.trustServerCertificate },
  entities: [Order, Panel, Device, DeviceField, Image, ImageField],
  migrations: [path.join(dbDir, 'migrations', '*.js')],
  synchronize: false,
  logging: config.db.logging,
});

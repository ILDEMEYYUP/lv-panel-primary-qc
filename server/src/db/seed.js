// npm run db:seed [-- <ad>] → src/db/seeds/<ad>.js siparişini veritabanına yazar (varsayılan: demo).
// Gerçek sipariş dosyaları kurum içidir ve git'e girmez; yalnızca bulunduğu makinede çalışır.
// Önce db:setup çalışmış olmalı.
import { dataSource } from './dataSource.js';
import { seedOrder } from './seeds/seedOrder.js';

const name = process.argv[2] ?? 'demo';
if (!/^[\w-]+$/.test(name)) throw new Error(`Invalid seed name: ${name}`);
const { default: order } = await import(`./seeds/${name}.js`);

await dataSource.initialize();
try {
  const result = await dataSource.transaction((manager) => seedOrder(manager, order));
  console.log(
    `Seeded order ${result.order.orderNo}: ${result.panels} panels, ${result.devices} devices, ${result.fields} fields.`,
  );
} finally {
  await dataSource.destroy();
}

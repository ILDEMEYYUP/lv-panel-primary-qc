import { Device } from '../entities/Device.js';
import { DeviceField } from '../entities/DeviceField.js';
import { Order } from '../entities/Order.js';
import { Panel } from '../entities/Panel.js';

// Bir siparişi panoları ve cihazlarıyla yazar. Hiçbir şey silinmez, var olan kayıt güncellenir:
// sipariş orderNo, pano (sipariş + pano no), cihaz (tür + mergeKey), alan (cihaz + key) ile bulunur.
// Böylece tekrar çalıştırılabilir ve panolara daha önce yüklenmiş görseller korunur.
export async function seedOrder(manager, { panels, ...orderData }) {
  const orders = manager.getRepository(Order);
  const order = await orders.save({
    ...(await orders.findOneBy({ orderNo: orderData.orderNo })),
    ...orderData,
  });

  const counts = { panels: 0, devices: 0, fields: 0 };
  for (const [index, { devices, isEmpty = false, ...panelData }] of panels.entries()) {
    const panelRepo = manager.getRepository(Panel);
    const panel = await panelRepo.save({
      ...(await panelRepo.findOneBy({ orderId: order.id, panelNo: panelData.panelNo })),
      ...panelData,
      orderId: order.id,
      position: index + 1,
      isEmpty,
    });
    counts.panels++;

    for (const { fields, ...deviceData } of devices) {
      const deviceRepo = manager.getRepository(Device);
      const device = await deviceRepo.save({
        ...(await deviceRepo.findOneBy({ deviceType: deviceData.deviceType, mergeKey: deviceData.mergeKey })),
        ...deviceData,
        panelId: panel.id,
      });
      counts.devices++;

      const fieldRepo = manager.getRepository(DeviceField);
      for (const [key, value] of Object.entries(fields)) {
        if (value == null) continue;
        await fieldRepo.save({
          ...(await fieldRepo.findOneBy({ deviceId: device.id, key })),
          deviceId: device.id,
          key,
          value,
        });
        counts.fields++;
      }
    }
  }
  return { order, ...counts };
}

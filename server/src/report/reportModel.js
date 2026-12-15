import { DEVICE_TYPES } from '../devices/deviceTypes.js';
import * as deviceRepository from '../repositories/deviceRepository.js';
import * as orderRepository from '../repositories/orderRepository.js';

// Device types that appear in the primary list (PL), in column order: the panel label is not a device.
export const REPORT_DEVICE_TYPES = Object.keys(DEVICE_TYPES).filter((type) => DEVICE_TYPES[type].mergeKey);

// The primary list of an order as plain data, with no layout in it. The PDF and Excel renderers (and the
// report preview) are all fed from this one model, so the content is decided in one place.
//   header   — the PL header: order no, customer, cubicle type, controlled by
//   summary  — panel / device / pending image / incomplete device counts
//   panels[] — in PL order; devices grouped by type, each list in the order the devices were added.
//              A device is { id, mergeKey, tag, designation, yellowLabel, ...its field values, missingFields,
//              complete } (complete: null for a type with no report fields marked).
//              isEmpty: the panel is marked as having nothing for the PL ("PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR.").
//              missingFields: its devices whose report fields are blank (deviceTypes.js: reportRequired).
//   missingFields — the same across the order, with the panel number. A report is never blocked by them.
// Returns null when the order is not registered.
export async function buildReportModel(orderNo) {
  const order = await orderRepository.findOrder(orderNo);
  if (!order) return null;
  const [panels, devices] = await Promise.all([orderRepository.listPanels(orderNo), deviceRepository.listByOrder(orderNo)]);

  const byPanel = Map.groupBy(devices, (device) => device.panelId);
  const reportPanels = panels.map((panel) => {
    const panelDevices = byPanel.get(panel.id) ?? [];
    return {
      panelNo: panel.panelNo,
      position: panel.position,
      isEmpty: panel.isEmpty && panelDevices.length === 0,
      pendingImageCount: panel.pendingCount,
      devices: Object.fromEntries(
        REPORT_DEVICE_TYPES.map((type) => [type, panelDevices.filter((d) => d.deviceType === type).map(toReportDevice)]),
      ),
      missingFields: panelDevices.filter((d) => d.missingFields.length > 0).map(toMissing),
    };
  });

  return {
    header: {
      orderNo: order.orderNo,
      customer: order.customer,
      cubicleType: order.cubicleType,
      controlledBy: order.controlledBy,
    },
    summary: {
      panelCount: panels.length,
      deviceCount: devices.length,
      pendingImageCount: panels.reduce((sum, p) => sum + p.pendingCount, 0),
      incompleteDeviceCount: devices.filter((d) => d.missingFields.length > 0).length,
    },
    panels: reportPanels,
    missingFields: reportPanels.flatMap((p) => p.missingFields.map((m) => ({ panelNo: p.panelNo, ...m }))),
  };
}

function toReportDevice({ id, deviceType, mergeKey, tag, designation, yellowLabel, fields, missingFields, complete }) {
  const values = Object.fromEntries(fields.map((f) => [f.key, f.value]));
  // The merge key is the device's identity; older records may not repeat it as a field.
  const keyField = DEVICE_TYPES[deviceType].mergeKey;
  return {
    id,
    mergeKey,
    tag,
    designation,
    yellowLabel,
    ...values,
    [keyField]: values[keyField] ?? mergeKey,
    missingFields,
    complete,
  };
}

function toMissing({ id, deviceType, mergeKey, designation, missingFields }) {
  return { deviceId: id, deviceType, mergeKey, designation, fields: missingFields };
}

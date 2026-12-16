import { dataSource } from '../db/dataSource.js';
import { IMAGE_STATUS } from '../db/entities/Image.js';
import { INCOMPLETE_DEVICE_SQL } from './deviceRepository.js';

// What happened lately, newest first, read from the records' own timestamps (there is no event table):
//   device_created   — a device was recorded by an approval (devices.createdAt)
//   device_completed — a device that has every report field was changed after it was recorded: the change that
//                      completed it, or a later one (devices.updatedAt)
//   device_edited    — values corrected by hand ("Düzenle"), one event per save (device_edits.editedAt)
//   label_uploaded / label_read — a panel label photo, as uploaded or once its numbers were read (images.createdAt)
//   label_approved   — a panel label photo approved on its own (its fields' reviewedAt)
// Each event names its order and panel, so it can open the panel; device events carry the device's merge key,
// label events the photo. Returns [{ type, at, orderNo, panelNo, deviceId, deviceType, mergeKey, imageId, keys }].
export async function listRecent({ limit }) {
  const rows = await dataSource.query(
    `SELECT TOP (@0) e.* FROM (
       SELECT 'device_created' AS type, d.createdAt AS at, d.id AS deviceId, d.deviceType, d.mergeKey,
              NULL AS imageId, NULL AS keys, d.panelId
       FROM devices d
       UNION ALL
       SELECT 'device_completed', d.updatedAt, d.id, d.deviceType, d.mergeKey, NULL, NULL, d.panelId
       FROM devices d
       WHERE d.updatedAt > DATEADD(second, 1, d.createdAt) AND NOT (${INCOMPLETE_DEVICE_SQL})
       UNION ALL
       SELECT 'device_edited', x.editedAt, d.id, d.deviceType, d.mergeKey, NULL, x.keys, d.panelId
       FROM (SELECT deviceId, editedAt, STRING_AGG([key], ',') AS keys FROM device_edits GROUP BY deviceId, editedAt) x
       JOIN devices d ON d.id = x.deviceId
       UNION ALL
       SELECT CASE WHEN i.status = '${IMAGE_STATUS.UPLOADED}' THEN 'label_uploaded' ELSE 'label_read' END,
              i.createdAt, NULL, i.deviceType, NULL, i.id, NULL, i.panelId
       FROM images i
       WHERE i.deviceType = 'panel_label' AND i.panelId IS NOT NULL
       UNION ALL
       SELECT 'label_approved', r.reviewedAt, NULL, i.deviceType, NULL, i.id, NULL, i.panelId
       FROM images i
       JOIN (SELECT imageId, MAX(reviewedAt) AS reviewedAt FROM image_fields GROUP BY imageId) r ON r.imageId = i.id
       WHERE i.deviceType = 'panel_label' AND i.status = '${IMAGE_STATUS.REVIEWED}' AND i.panelId IS NOT NULL
             AND r.reviewedAt IS NOT NULL
     ) e
     ORDER BY e.at DESC, e.type`,
    [limit],
  );
  if (rows.length === 0) return [];

  // Order and panel numbers of the events, in one more query whatever their number.
  const panelIds = [...new Set(rows.map((r) => r.panelId))];
  const panels = await dataSource.query(
    `SELECT p.id, p.panelNo, o.orderNo FROM panels p JOIN orders o ON o.id = p.orderId
     WHERE p.id IN (${panelIds.map((_, i) => `@${i}`).join(', ')})`,
    panelIds,
  );
  const panelById = new Map(panels.map((p) => [p.id, p]));
  return rows.map((row) => ({
    type: row.type,
    at: row.at.toISOString(),
    orderNo: panelById.get(row.panelId)?.orderNo ?? null,
    panelNo: panelById.get(row.panelId)?.panelNo ?? null,
    deviceId: row.deviceId,
    deviceType: row.deviceType,
    mergeKey: row.mergeKey,
    imageId: row.imageId?.toLowerCase() ?? null,
    keys: row.keys ? row.keys.split(',') : [],
  }));
}

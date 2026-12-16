import { dataSource } from '../db/dataSource.js';
import { escapeLike } from '../db/sql.js';
import { PENDING_STATUSES } from '../db/entities/Image.js';
import { Order } from '../db/entities/Order.js';
import { Panel } from '../db/entities/Panel.js';
import { isUniqueViolation } from '../errors.js';
import { INCOMPLETE_DEVICE_SQL } from './deviceRepository.js';

// Sipariş ve pano yalnızca açıkça oluşturulur (aşağıdaki create* ya da seed); yükleme kayıt açmaz.
// Eşzamanlı iki oluşturmada unique kısıtına takılan taraf null alır, çağıran 409 döner.
export async function createOrder({ orderNo, customer, cubicleType, controlledBy }) {
  try {
    await dataSource.getRepository(Order).insert({ orderNo, customer, cubicleType, controlledBy });
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }
  return findOrder(orderNo);
}

// Sonradan eklenen pano rapordaki sıranın sonuna yazılır.
export async function createPanel(orderId, orderNo, panelNo) {
  const [{ next }] = await dataSource.query('SELECT ISNULL(MAX(position), 0) + 1 AS next FROM panels WHERE orderId = @0', [
    orderId,
  ]);
  try {
    await dataSource.getRepository(Panel).insert({ orderId, panelNo, position: next });
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }
  return findPanel(orderNo, panelNo);
}

// Marks the panel as having no primary devices (or takes the mark back). One statement checks and writes, so a
// device recorded meanwhile is not left in a panel marked empty. false: the panel has devices.
export async function setPanelEmpty(panelId, isEmpty) {
  if (!isEmpty) {
    await dataSource.query('UPDATE panels SET isEmpty = 0 WHERE id = @0', [panelId]);
    return true;
  }
  const [{ updated }] = await dataSource.query(
    `UPDATE panels SET isEmpty = 1 WHERE id = @0 AND NOT EXISTS (SELECT 1 FROM devices WHERE panelId = @0);
     SELECT @@ROWCOUNT AS updated`,
    [panelId],
  );
  return updated === 1;
}

// Yüklemenin bağlanacağı kayıtlar: { order, panel }, bulunamayan null.
export async function findUploadTarget(orderNo, panelNo) {
  const order = orderNo ? await dataSource.getRepository(Order).findOneBy({ orderNo }) : null;
  const panel = order && panelNo ? await dataSource.getRepository(Panel).findOneBy({ orderId: order.id, panelNo }) : null;
  return { order, panel };
}

// Sipariş ve pano listeleri sayımlarıyla birlikte tek sorguda okunur (N+1 yok):
// cihaz/görsel sayıları önce pano bazında, sonra sipariş bazında toplanır.
const pendingList = PENDING_STATUSES.map((s) => `'${s}'`).join(', ');

const PANEL_STATS = `
  panelStats AS (
    SELECT p.id, p.orderId, p.panelNo, p.position, p.isEmpty, p.lot, p.panoSira, p.typical, p.createdAt,
           ISNULL(d.deviceCount, 0) AS deviceCount,
           ISNULL(d.incompleteDeviceCount, 0) AS incompleteDeviceCount,
           ISNULL(i.imageCount, 0) AS imageCount,
           ISNULL(i.pendingCount, 0) AS pendingCount
    FROM panels p
    LEFT JOIN (
      SELECT panelId, COUNT(*) AS deviceCount, SUM(incomplete) AS incompleteDeviceCount
      FROM (SELECT d.panelId, CASE WHEN ${INCOMPLETE_DEVICE_SQL} THEN 1 ELSE 0 END AS incomplete FROM devices d) dc
      GROUP BY panelId
    ) d ON d.panelId = p.id
    LEFT JOIN (
      SELECT panelId, COUNT(*) AS imageCount,
             SUM(CASE WHEN status IN (${pendingList}) THEN 1 ELSE 0 END) AS pendingCount
      FROM images WHERE panelId IS NOT NULL GROUP BY panelId
    ) i ON i.panelId = p.id
  )`;

// Panosu olmayan siparişe yüklenen görseller de siparişin sayımına girer; bu yüzden görseller
// sipariş bazında ayrıca toplanır.
const ORDER_SUMMARY = `
  WITH ${PANEL_STATS},
  orderPanels AS (
    SELECT orderId, COUNT(*) AS panelCount, SUM(deviceCount) AS deviceCount,
           SUM(incompleteDeviceCount) AS incompleteDeviceCount,
           SUM(CASE WHEN isEmpty = 1 OR deviceCount > 0 THEN 1 ELSE 0 END) AS coveredPanelCount,
           -- The panel rule of toPanel below: marked empty, or devices with nothing pending and nothing missing.
           SUM(CASE WHEN isEmpty = 1 OR (deviceCount > 0 AND pendingCount = 0 AND incompleteDeviceCount = 0)
                    THEN 1 ELSE 0 END) AS completedPanelCount
    FROM panelStats GROUP BY orderId
  ),
  orderImages AS (
    SELECT orderId, COUNT(*) AS imageCount,
           SUM(CASE WHEN status IN (${pendingList}) THEN 1 ELSE 0 END) AS pendingCount
    FROM images WHERE orderId IS NOT NULL GROUP BY orderId
  )
  SELECT o.orderNo, o.customer, o.cubicleType, o.controlledBy, o.createdAt,
         ISNULL(op.panelCount, 0) AS panelCount,
         ISNULL(op.coveredPanelCount, 0) AS coveredPanelCount,
         ISNULL(op.completedPanelCount, 0) AS completedPanelCount,
         ISNULL(op.deviceCount, 0) AS deviceCount,
         ISNULL(op.incompleteDeviceCount, 0) AS incompleteDeviceCount,
         ISNULL(oi.imageCount, 0) AS imageCount,
         ISNULL(oi.pendingCount, 0) AS pendingCount
  FROM orders o
  LEFT JOIN orderPanels op ON op.orderId = o.id
  LEFT JOIN orderImages oi ON oi.orderId = o.id`;

// q sipariş numarası veya müşteride geçen metin olarak aranır; %, _ ve [ joker değil, harf olarak.
export async function listOrders({ q } = {}) {
  const term = q?.trim();
  const rows = term
    ? await dataSource.query(
        `${ORDER_SUMMARY} WHERE o.orderNo LIKE @0 ESCAPE '\\' OR o.customer LIKE @0 ESCAPE '\\'
         ORDER BY o.createdAt DESC, o.orderNo`,
        [`%${escapeLike(term)}%`],
      )
    : await dataSource.query(`${ORDER_SUMMARY} ORDER BY o.createdAt DESC, o.orderNo`);
  return rows.map(toOrder);
}

export async function findOrder(orderNo) {
  const [row] = await dataSource.query(`${ORDER_SUMMARY} WHERE o.orderNo = @0`, [orderNo]);
  return row ? toOrder(row) : null;
}

// Seed'den gelen panolar PL sırasıyla (position), sonradan yüklemeyle açılanlar en sonda.
export async function listPanels(orderNo) {
  const rows = await dataSource.query(
    `WITH ${PANEL_STATS}
     SELECT ps.* FROM panelStats ps JOIN orders o ON o.id = ps.orderId
     WHERE o.orderNo = @0
     ORDER BY CASE WHEN ps.position IS NULL THEN 1 ELSE 0 END, ps.position, ps.id`,
    [orderNo],
  );
  return rows.map(toPanel);
}

export async function findPanel(orderNo, panelNo) {
  const [row] = await dataSource.query(
    `WITH ${PANEL_STATS}
     SELECT ps.*, o.orderNo, o.customer, o.cubicleType, o.controlledBy
     FROM panelStats ps JOIN orders o ON o.id = ps.orderId
     WHERE o.orderNo = @0 AND ps.panelNo = @1`,
    [orderNo, panelNo],
  );
  if (!row) return null;
  return {
    ...toPanel(row),
    order: { orderNo: row.orderNo, customer: row.customer, cubicleType: row.cubicleType, controlledBy: row.controlledBy },
  };
}

// Durum: hiç cihaz/görsel yoksa başlanmadı; bekleyen görsel ve eksik cihaz yoksa ve her pano ya cihazlı ya da
// "boş" işaretliyse tamamlandı; diğer her durumda devam ediyor. Bekleyen sayısı ayrıca döner.
function toOrder(row) {
  let status = 'in_progress';
  if (row.deviceCount === 0 && row.imageCount === 0) status = 'not_started';
  else if (
    row.pendingCount === 0 &&
    row.incompleteDeviceCount === 0 &&
    row.panelCount > 0 &&
    row.coveredPanelCount === row.panelCount
  ) {
    status = 'completed';
  }
  return {
    orderNo: row.orderNo,
    customer: row.customer,
    cubicleType: row.cubicleType,
    controlledBy: row.controlledBy,
    panelCount: row.panelCount,
    completedPanelCount: row.completedPanelCount,
    deviceCount: row.deviceCount,
    incompleteDeviceCount: row.incompleteDeviceCount,
    imageCount: row.imageCount,
    pendingCount: row.pendingCount,
    status,
    createdAt: row.createdAt.toISOString(),
  };
}

// A panel is completed when nothing waits for review and every device has its report fields
// (deviceTypes.js: reportRequired); one incomplete device keeps it in progress. A panel marked as having no
// primary devices is completed: its report row is settled (photos waiting in it are still counted).
function toPanel(row) {
  let status = 'in_progress';
  if (row.isEmpty) status = 'completed';
  else if (row.deviceCount === 0 && row.imageCount === 0) status = 'not_started';
  else if (row.pendingCount === 0 && row.deviceCount > 0 && row.incompleteDeviceCount === 0) status = 'completed';
  return {
    id: row.id,
    panelNo: row.panelNo,
    position: row.position,
    isEmpty: Boolean(row.isEmpty),
    lot: row.lot,
    panoSira: row.panoSira,
    typical: row.typical,
    deviceCount: row.deviceCount,
    incompleteDeviceCount: row.incompleteDeviceCount,
    imageCount: row.imageCount,
    pendingCount: row.pendingCount,
    status,
  };
}

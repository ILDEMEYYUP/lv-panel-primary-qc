import { Router } from 'express';
import { HttpError, isOrderNo } from '../errors.js';
import * as deviceRepository from '../repositories/deviceRepository.js';
import * as imageRepository from '../repositories/imageRepository.js';
import * as orderRepository from '../repositories/orderRepository.js';
import { toImageResponse } from './images.js';

// Sipariş ve pano doğal anahtarlarıyla adreslenir (/orders/7024064429/panels/11): operatörün
// etiketten okuduğu numarayla aynıdır. Pano numarası yalnızca sipariş içinde benzersiz olduğu için iç içedir.
export const router = Router();

router.get('/orders', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  res.json(await orderRepository.listOrders({ q }));
});

// Yeni sipariş: numara, rapor başlığındaki müşteri ve pano tipi zorunlu; kontrol eden sonradan da girilebilir.
router.post('/orders', async (req, res) => {
  const body = req.body ?? {};
  const orderNo = text(body, 'orderNo', { max: 50, required: true });
  if (!isOrderNo(orderNo)) {
    throw new HttpError(400, 'INVALID_ORDER_NO', 'orderNo must be 7024 followed by 6 digits.', { field: 'orderNo' });
  }
  const values = {
    orderNo,
    customer: text(body, 'customer', { max: 200, required: true }),
    cubicleType: text(body, 'cubicleType', { max: 100, required: true }),
    controlledBy: text(body, 'controlledBy', { max: 100 }),
  };
  const order = await orderRepository.createOrder(values);
  if (!order) {
    throw new HttpError(409, 'ORDER_EXISTS', `Order ${orderNo} is already registered.`, { field: 'orderNo', orderNo });
  }
  res.status(201).json(order);
});

router.get('/orders/:orderNo', async (req, res) => {
  res.json(await findOrderOrThrow(req.params.orderNo));
});

router.get('/orders/:orderNo/panels', async (req, res) => {
  await findOrderOrThrow(req.params.orderNo);
  res.json(await orderRepository.listPanels(req.params.orderNo));
});

router.post('/orders/:orderNo/panels', async (req, res) => {
  const { orderNo } = req.params;
  const { order } = await orderRepository.findUploadTarget(orderNo, null);
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', `Order ${orderNo} is not registered.`, { orderNo });
  const panelNo = text(req.body ?? {}, 'panelNo', { max: 50, required: true });
  const panel = await orderRepository.createPanel(order.id, orderNo, panelNo);
  if (!panel) {
    throw new HttpError(409, 'PANEL_EXISTS', `Panel ${panelNo} is already registered in order ${orderNo}.`, {
      field: 'panelNo',
      orderNo,
      panelNo,
    });
  }
  res.status(201).json(panel);
});

router.get('/orders/:orderNo/panels/:panelNo', async (req, res) => {
  res.json(await findPanelOrThrow(req.params));
});

// { isEmpty }: the panel has nothing for the primary list ("PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR."), or the mark
// is taken back. A panel with a device cannot be marked (409); recording a device in a marked panel clears it.
router.patch('/orders/:orderNo/panels/:panelNo', async (req, res) => {
  const panel = await findPanelOrThrow(req.params);
  const { isEmpty } = req.body ?? {};
  if (typeof isEmpty !== 'boolean') {
    throw new HttpError(400, 'INVALID_IS_EMPTY', 'isEmpty must be true or false.', { field: 'isEmpty' });
  }
  if (!(await orderRepository.setPanelEmpty(panel.id, isEmpty))) {
    throw new HttpError(409, 'PANEL_HAS_DEVICES', `Panel ${panel.panelNo} has devices and cannot be marked empty.`, {
      panelNo: panel.panelNo,
      deviceCount: panel.deviceCount,
    });
  }
  res.json(await findPanelOrThrow(req.params));
});

router.get('/orders/:orderNo/panels/:panelNo/images', async (req, res) => {
  const panel = await findPanelOrThrow(req.params);
  const images = await imageRepository.listByPanel(panel.id);
  res.json(images.map(toImageResponse));
});

router.get('/orders/:orderNo/panels/:panelNo/devices', async (req, res) => {
  const panel = await findPanelOrThrow(req.params);
  res.json(await deviceRepository.listByPanel(panel.id));
});

async function findOrderOrThrow(orderNo) {
  const order = await orderRepository.findOrder(orderNo);
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', `Order ${orderNo} is not registered.`, { orderNo });
  return order;
}

async function findPanelOrThrow({ orderNo, panelNo }) {
  const panel = await orderRepository.findPanel(orderNo, panelNo);
  if (!panel) {
    throw new HttpError(404, 'PANEL_NOT_FOUND', `Panel ${panelNo} is not registered in order ${orderNo}.`, {
      orderNo,
      panelNo,
    });
  }
  return panel;
}

// Gövdedeki metin alanı: kırpılır, boş metin "yok" sayılır. Hata cevabı alanı söyler (form altında gösterilir).
function text(body, key, { max, required = false }) {
  const raw = body[key];
  if (raw != null && typeof raw !== 'string') {
    throw new HttpError(400, 'INVALID_FIELD_VALUE', `${key} must be a string.`, { field: key });
  }
  const value = raw?.trim() || null;
  if (!value && required) throw new HttpError(400, 'FIELD_REQUIRED', `${key} is required.`, { field: key });
  if (value && value.length > max) {
    throw new HttpError(400, 'FIELD_TOO_LONG', `${key} must be at most ${max} characters.`, { field: key });
  }
  return value;
}

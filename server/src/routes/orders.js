import { Router } from 'express';
import { HttpError } from '../errors.js';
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

router.get('/orders/:orderNo', async (req, res) => {
  res.json(await findOrderOrThrow(req.params.orderNo));
});

router.get('/orders/:orderNo/panels', async (req, res) => {
  await findOrderOrThrow(req.params.orderNo);
  res.json(await orderRepository.listPanels(req.params.orderNo));
});

router.get('/orders/:orderNo/panels/:panelNo', async (req, res) => {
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
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', `Order ${orderNo} not found.`);
  return order;
}

async function findPanelOrThrow({ orderNo, panelNo }) {
  const panel = await orderRepository.findPanel(orderNo, panelNo);
  if (!panel) throw new HttpError(404, 'PANEL_NOT_FOUND', `Panel ${panelNo} of order ${orderNo} not found.`);
  return panel;
}

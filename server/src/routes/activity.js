import { Router } from 'express';
import { parseLimit } from '../errors.js';
import * as activityRepository from '../repositories/activityRepository.js';

export const router = Router();

// The latest things that happened across all orders (repositories/activityRepository.js), for the start page.
router.get('/activity', async (req, res) => {
  const limit = parseLimit(req.query.limit, { fallback: 8, max: 50 });
  res.json(await activityRepository.listRecent({ limit }));
});

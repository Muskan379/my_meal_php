import express from 'express';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { computeFinancialAnalytics } from '../services/analyticsService.js';

const router = express.Router();

router.use(requireAuth, requireVerified);

// GET /api/analytics/financial?period=daily|weekly|monthly|yearly|custom|all&from=...&to=...&groupBy=...
router.get('/financial', async (req, res, next) => {
  try {
    const data = await computeFinancialAnalytics(req.user.businessId, req.query);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;

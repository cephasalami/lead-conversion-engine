import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import asyncHandler from 'express-async-handler';

const router = Router();
const prisma = new PrismaClient();

// ─── List all leads with optional status filter ─────────────────────────────
router.get('/', asyncHandler(async (req, res) => {
  const { status } = req.query;

  const where: any = {};
  if (status && typeof status === 'string') {
    where.status = status;
  }

  const leads = await prisma.lead.findMany({
    where,
    orderBy: { created_at: 'desc' },
    select: {
      id: true,
      name: true,
      phone_number: true,
      status: true,
      occupation_status: true,
      interest: true,
      urgency: true,
      followup_count: true,
      last_followup_at: true,
      handoff_reason: true,
      created_at: true,
    },
  });

  res.json({ leads, count: leads.length });
}));

// ─── Get a single lead with full conversation history ───────────────────────
router.get('/:id', asyncHandler(async (req, res) => {
  const lead = await prisma.lead.findUnique({
    where: { id: req.params.id as string },
    include: {
      messages: {
        orderBy: { timestamp: 'asc' },
      },
    },
  });

  if (!lead) {
    res.status(404).json({ error: 'Lead not found' });
    return;
  }

  res.json({ lead });
}));

// ─── Pause a lead (stop AI from responding) ─────────────────────────────────
router.post('/:id/pause', asyncHandler(async (req, res) => {
  const lead = await prisma.lead.update({
    where: { id: req.params.id as string },
    data: { status: 'PAUSED' },
  });
  res.json({ message: 'Lead paused. AI will no longer respond.', lead });
}));

// ─── Resume a paused lead ───────────────────────────────────────────────────
router.post('/:id/resume', asyncHandler(async (req, res) => {
  const lead = await prisma.lead.update({
    where: { id: req.params.id as string },
    data: { status: 'ACTIVE_CHAT' },
  });
  res.json({ message: 'Lead resumed. AI will respond again.', lead });
}));

// ─── Mark a lead as converted ───────────────────────────────────────────────
router.post('/:id/convert', asyncHandler(async (req, res) => {
  const lead = await prisma.lead.update({
    where: { id: req.params.id as string },
    data: { status: 'CONVERTED' },
  });
  res.json({ message: 'Lead marked as converted!', lead });
}));

// ─── Request human handoff ──────────────────────────────────────────────────
router.post('/:id/handoff', asyncHandler(async (req, res) => {
  const { reason } = req.body;
  const lead = await prisma.lead.update({
    where: { id: req.params.id as string },
    data: {
      status: 'HANDOFF',
      handoff_reason: reason || 'Manual handoff requested',
    },
  });
  res.json({ message: 'Lead moved to handoff. You can now respond manually.', lead });
}));

// ─── Dashboard stats ────────────────────────────────────────────────────────
router.get('/stats/overview', asyncHandler(async (_req, res) => {
  const [pending, active, converted, paused, handoff, total] = await Promise.all([
    prisma.lead.count({ where: { status: 'PENDING' } }),
    prisma.lead.count({ where: { status: 'ACTIVE_CHAT' } }),
    prisma.lead.count({ where: { status: 'CONVERTED' } }),
    prisma.lead.count({ where: { status: 'PAUSED' } }),
    prisma.lead.count({ where: { status: 'HANDOFF' } }),
    prisma.lead.count(),
  ]);

  res.json({
    total,
    pending,
    active,
    converted,
    paused,
    handoff,
    conversion_rate: total > 0 ? ((converted / total) * 100).toFixed(1) + '%' : '0%',
  });
}));

export default router;

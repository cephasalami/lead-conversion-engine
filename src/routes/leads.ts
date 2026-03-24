import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import asyncHandler from 'express-async-handler';

const router = Router();
const prisma = new PrismaClient();

router.post('/ingest', asyncHandler(async (req, res) => {
  const { name, phone_number, age, occupation_status, current_situation, interest, urgency, permission, level } = req.body;

  // Normalize phone number to only digits
  const normalizedPhone = (phone_number || '').replace(/\D/g, '');

  if (!name || !normalizedPhone) {
    res.status(400).json({ error: 'Name and a valid phone_number are required' });
    return;
  }

  // Check if lead already exists
  const existingLead = await prisma.lead.findUnique({
    where: { phone_number: normalizedPhone }
  });

  if (existingLead) {
    res.status(409).json({ error: 'Lead with this phone number already exists' });
    return;
  }

  // Calculate scheduled time (exactly 30 minutes from now)
  const scheduled_time = new Date(Date.now() + 30 * 60 * 1000);

  const newLead = await prisma.lead.create({
    data: {
      name,
      phone_number: normalizedPhone,
      age: age || null,
      occupation_status: occupation_status || null,
      current_situation: current_situation || null,
      interest: interest || null,
      urgency: urgency || null,
      permission: permission || null,
      level: level || null,
      scheduled_time,
      status: 'PENDING',
    },
  });

  res.status(201).json({ message: 'Lead ingested successfully', lead: newLead });
}));

export default router;

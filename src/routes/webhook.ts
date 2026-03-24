import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import asyncHandler from 'express-async-handler';
import { normalizePhoneNumber } from '../utils/phone';
import { processMessageWithAI } from '../services/ai';

const router = Router();
const prisma = new PrismaClient();

router.post('/', asyncHandler(async (req, res) => {
  // Webhooks from Evolution API usually have a specific shape
  const body = req.body;

  // Basic check for Evolution API event
  // Depending on Evolution API payload shape:
  // Usually { event: "messages.upsert", data: { messages: [ ... ] }, instance: "..." }
  
  if (!body || body.event !== 'messages.upsert') {
    // Not a message upsert event, just ignore and return 200 OK
    res.status(200).send('OK');
    return;
  }

  const messages = body.data?.messages || [];
  if (messages.length === 0) {
    res.status(200).send('OK');
    return;
  }

  const msg = messages[0];
  
  // Ignore messages from ourselves
  if (msg.key?.fromMe) {
    res.status(200).send('OK');
    return;
  }

  const remoteJid = msg.key?.remoteJid;
  const messageContent = msg.message?.conversation || msg.message?.extendedTextMessage?.text;

  if (!remoteJid || !messageContent) {
    res.status(200).send('OK');
    return;
  }

  // remoteJid format is "123456789@s.whatsapp.net"
  const rawPhoneNumber = remoteJid.split('@')[0];
  const normalizedPhone = normalizePhoneNumber(rawPhoneNumber);

  // The Bouncer: Database Check
  const lead = await prisma.lead.findUnique({
    where: { phone_number: normalizedPhone }
  });

  if (!lead || lead.status !== 'ACTIVE_CHAT') {
    // NO MATCH or NOT ACTIVE. The AI never sees the message. 
    // Return 200 OK so we can reply manually on WhatsApp app like normal.
    res.status(200).send('OK');
    return;
  }

  // IF MATCH: Proceed to the AI
  await processMessageWithAI(lead.id, remoteJid, messageContent, body.instance);

  res.status(200).send('OK');
}));

export default router;

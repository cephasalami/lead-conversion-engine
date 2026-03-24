import cron from 'node-cron';
import { PrismaClient } from '@prisma/client';
import { generateWelcomeMessage, generateFollowUpMessage, sendEvolutionMessage } from '../services/ai';

const prisma = new PrismaClient();

const MAX_FOLLOWUPS = 3;
// Time between follow-ups: 6 hours
const FOLLOWUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function startCronJobs() {
  // ─── Job 1: 30-Minute Delay (PENDING → ACTIVE_CHAT) ──────────────────────
  cron.schedule('* * * * *', async () => {
    try {
      const now = new Date();

      const readyLeads = await prisma.lead.findMany({
        where: {
          status: 'PENDING',
          scheduled_time: { lte: now },
        },
      });

      if (readyLeads.length === 0) return;

      console.log('[CRON:OUTREACH] Found ' + readyLeads.length + ' lead(s) ready for outreach.');

      for (const lead of readyLeads) {
        try {
          const remoteJid = lead.phone_number + '@s.whatsapp.net';

          // Generate a personalized welcome message using Gemini + prospect data
          const welcomeMessage = await generateWelcomeMessage(lead);

          await sendEvolutionMessage(remoteJid, welcomeMessage);

          // Save the welcome message to conversation history
          await prisma.message.create({
            data: {
              lead_id: lead.id,
              role: 'MODEL',
              content: welcomeMessage,
            },
          });

          // Update status to ACTIVE_CHAT and record follow-up time
          await prisma.lead.update({
            where: { id: lead.id },
            data: {
              status: 'ACTIVE_CHAT',
              last_followup_at: now,
            },
          });

          console.log('[CRON:OUTREACH] Activated lead: ' + lead.name + ' (' + lead.phone_number + ')');
        } catch (err) {
          console.error('[CRON:OUTREACH] Failed to activate lead ' + lead.id + ':', err);
        }
      }
    } catch (err) {
      console.error('[CRON:OUTREACH] Error:', err);
    }
  });

  // ─── Job 2: Follow-Up Reminders for Silent Leads ─────────────────────────
  // Runs every 30 minutes to check for leads that haven't replied
  cron.schedule('*/30 * * * *', async () => {
    try {
      const now = new Date();
      const cutoff = new Date(now.getTime() - FOLLOWUP_INTERVAL_MS);

      // Find ACTIVE_CHAT leads who:
      // 1. Have not been followed up recently (last_followup_at < cutoff)
      // 2. Have not exceeded max follow-ups
      const silentLeads = await prisma.lead.findMany({
        where: {
          status: 'ACTIVE_CHAT',
          followup_count: { lt: MAX_FOLLOWUPS },
          last_followup_at: { lte: cutoff },
        },
        include: {
          messages: {
            orderBy: { timestamp: 'desc' },
            take: 1,
          },
        },
      });

      if (silentLeads.length === 0) return;

      // Filter to only leads where the last message was from MODEL (they haven't replied)
      const needsFollowUp = silentLeads.filter(lead => {
        if (lead.messages.length === 0) return true;
        return lead.messages[0].role === 'MODEL';
      });

      if (needsFollowUp.length === 0) return;

      console.log('[CRON:FOLLOWUP] Found ' + needsFollowUp.length + ' silent lead(s) needing follow-up.');

      for (const lead of needsFollowUp) {
        try {
          const nextCount = lead.followup_count + 1;
          const remoteJid = lead.phone_number + '@s.whatsapp.net';

          // Generate AI-crafted follow-up
          const followUpMessage = await generateFollowUpMessage(lead, nextCount);

          await sendEvolutionMessage(remoteJid, followUpMessage);

          // Save to conversation history
          await prisma.message.create({
            data: {
              lead_id: lead.id,
              role: 'MODEL',
              content: followUpMessage,
            },
          });

          // Update follow-up tracking
          await prisma.lead.update({
            where: { id: lead.id },
            data: {
              followup_count: nextCount,
              last_followup_at: now,
            },
          });

          console.log('[CRON:FOLLOWUP] Sent follow-up #' + nextCount + ' to ' + lead.name);

          // If this was the last follow-up, pause the lead
          if (nextCount >= MAX_FOLLOWUPS) {
            await prisma.lead.update({
              where: { id: lead.id },
              data: { status: 'PAUSED' },
            });
            console.log('[CRON:FOLLOWUP] Max follow-ups reached for ' + lead.name + '. Lead paused.');
          }
        } catch (err) {
          console.error('[CRON:FOLLOWUP] Failed for lead ' + lead.id + ':', err);
        }
      }
    } catch (err) {
      console.error('[CRON:FOLLOWUP] Error:', err);
    }
  });

  console.log('[CRON] All cron jobs started:');
  console.log('  - Outreach: every minute (PENDING -> ACTIVE_CHAT after 30min)');
  console.log('  - Follow-up: every 30 minutes (silent leads get up to 3 follow-ups)');
}

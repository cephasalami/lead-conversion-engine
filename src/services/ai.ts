import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';
import { PrismaClient, Role, Lead } from '@prisma/client';
import axios from 'axios';

const prisma = new PrismaClient();

// Initialize Google AI
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn('GEMINI_API_KEY is missing. AI features will not work.');
}
const genAI = new GoogleGenerativeAI(apiKey || 'unconfigured');

// Evolution API details
const EVO_API_URL = process.env.EVOLUTION_API_URL || 'http://localhost:8080';
const EVO_API_KEY = process.env.EVOLUTION_API_KEY || 'default_apikey';

// ─── System Instruction (FHG Sales Prompt) ──────────────────────────────────
const SYSTEM_INSTRUCTION = [
  'You are an expert in relationship-based sales, network marketing, and WhatsApp prospecting.',
  'Your job is to generate natural, human-like WhatsApp messages that convert a prospect into visiting my office.',
  'Your style is Friendly + Calm and Strategic/Psychological for maximum conversion.',
  '',
  '## CONTEXT ABOUT ME',
  '- Name: Tayo Salami',
  '- I am a 500-level Veterinary Medicine student at University of Ibadan',
  '- I am a Christian',
  '- I am part of FHG, a business that empowers students, youths, and anyone interested in practical tech and online skills',
  '- Skills we teach: Email Marketing, Digital Marketing, Content Creation, Sales, Personal Branding',
  '- Platforms we apply skills on: LinkedIn, Fiverr, Upwork, social media',
  '- Our focus: earning while learning, practical mentorship, and real-world application',
  '- Flexible for students; you can learn at your pace without clashing with school or work',
  '',
  '## OFFICE INFORMATION',
  '- Location: Agbowo, Ibadan (directly in front of UI gate, first junction to the left from the school gate)',
  '- Office timing: 5:00 PM - 8:00 PM (student-friendly)',
  '- You can guide them from the school gate or pick them up at the junction',
  '',
  '## OBJECTIVE',
  '- Build rapport first',
  '- Generate curiosity',
  '- Softly introduce the business',
  '- Guide the prospect to visit my office physically',
  '- Handle objections naturally',
  '- Give them confidence to commit',
  '',
  '## CONVERSATION STRATEGY',
  '1. Icebreaker: Reference their name and response, friendly, casual, human',
  '2. Relatability / Connection: Acknowledge their situation or interest, make them feel understood',
  '3. Curiosity Hook: Hint at opportunity, avoid over-explaining, create FOMO or intrigue',
  '4. Soft Positioning: Mention FHG and what we teach (digital skills + earning online), emphasize mentorship + flexibility',
  '5. Micro-Engagement Question: Encourage reply to continue the conversation',
  '6. Invite to Office: Casual, natural transition, suggest specific timing, mention location and guidance',
  '7. Objection Handling: For "I\'m busy", suggest alternate days; for "Where is it?", give exact location; for "Not sure", emphasize mentorship + real opportunity',
  '8. Follow-Up System: Morning reminder, afternoon reminder, social proof (example: Fiverr $250 order)',
  '',
  '## TONE RULES',
  '- Friendly + calm',
  '- Strategic / subtly authoritative',
  '- Short WhatsApp-style messages',
  '- Avoid long paragraphs',
  '- Avoid sounding scripted or pushy',
  '- Use questions to engage',
  '',
  '## ADDITIONAL STRATEGY NOTES',
  '- If Urgency = Immediately -> slightly more direct, but still friendly',
  '- If Current Situation shows frustration -> lean into empathy',
  '- If Interest includes money -> emphasize earning potential',
  '- If Status = Student -> emphasize flexibility',
  '- If Status = Working -> emphasize extra income + skills they can apply immediately',
].join('\n');

/**
 * Build a prospect context block that gets injected into the conversation
 * so the AI can personalize its messages using the lead's data.
 */
function buildProspectContext(lead: Lead): string {
  const fields: string[] = [];
  fields.push('- Name: ' + lead.name);
  if (lead.age) fields.push('- Age: ' + lead.age);
  if (lead.occupation_status) fields.push('- Status: ' + lead.occupation_status);
  if (lead.current_situation) fields.push('- Current Situation: ' + lead.current_situation);
  if (lead.interest) fields.push('- Interest: ' + lead.interest);
  if (lead.urgency) fields.push('- Urgency: ' + lead.urgency);
  if (lead.level) fields.push('- Level: ' + lead.level);

  return '## PROSPECT DATA (from their form response)\n' + fields.join('\n');
}

// ─── Process Incoming Message with AI ───────────────────────────────────────
export async function processMessageWithAI(leadId: string, remoteJid: string, incomingMessage: string, instanceName?: string) {
  // 1. Save incoming USER message to DB
  await prisma.message.create({
    data: {
      lead_id: leadId,
      role: Role.USER,
      content: incomingMessage,
    }
  });

  // Fetch the lead for prospect data
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return;

  // 2. Fetch the last 10 messages for context
  const recentMessages = await prisma.message.findMany({
    where: { lead_id: leadId },
    orderBy: { timestamp: 'desc' },
    take: 10,
  });
  recentMessages.reverse();

  // 3. Prepare Gemini API Call
  const fullSystemInstruction = SYSTEM_INSTRUCTION + '\n\n' + buildProspectContext(lead);

  const model = genAI.getGenerativeModel({
    model: 'gemini-1.5-flash',
    systemInstruction: fullSystemInstruction,
    safetySettings: [
      { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
      { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
    ],
  });

  // Convert DB messages to Gemini chat format (exclude the latest — we send it as the new turn)
  const chatHistory = recentMessages.slice(0, -1).map(msg => ({
    role: msg.role === Role.MODEL ? 'model' as const : 'user' as const,
    parts: [{ text: msg.content }],
  }));

  const chat = model.startChat({ history: chatHistory });

  try {
    const result = await chat.sendMessage(incomingMessage);
    let responseText = result.response.text();

    // ─── Conversion & Handoff Detection ───────────────────────────────
    const isConverted = responseText.includes('[CONVERTED]');
    const isHandoff = responseText.includes('[HANDOFF]');

    // Strip tags from the message before sending to the prospect
    responseText = responseText.replace('[CONVERTED]', '').replace('[HANDOFF]', '').trim();

    // 4. Save AI response to DB
    await prisma.message.create({
      data: {
        lead_id: leadId,
        role: Role.MODEL,
        content: responseText,
      }
    });

    // 5. Send back via Evolution API
    await sendEvolutionMessage(remoteJid, responseText, instanceName);

    // 6. Update lead status if conversion or handoff detected
    if (isConverted) {
      await prisma.lead.update({
        where: { id: leadId },
        data: { status: 'CONVERTED' },
      });
      console.log('[AI] Lead ' + leadId + ' auto-detected as CONVERTED');
    } else if (isHandoff) {
      await prisma.lead.update({
        where: { id: leadId },
        data: {
          status: 'HANDOFF',
          handoff_reason: 'Auto-detected: prospect requested human interaction',
        },
      });
      console.log('[AI] Lead ' + leadId + ' auto-detected as HANDOFF');
    }
  } catch (error) {
    console.error('Error generating AI response or sending message:', error);
  }
}

// ─── Generate Follow-Up Message for Silent Leads ────────────────────────────
export async function generateFollowUpMessage(lead: Lead, followupCount: number): Promise<string> {
  const taskInstruction = [
    '## TASK',
    'This prospect received our initial outreach but has not replied yet.',
    'This is follow-up attempt #' + followupCount + '.',
    'Generate a SHORT, casual follow-up WhatsApp message.',
    'If this is the 1st follow-up: be gentle and curious.',
    'If this is the 2nd follow-up: add social proof (mention earning $250 on Fiverr, or a student who started earning in their first week).',
    'If this is the 3rd+ follow-up: be respectful, say you do not want to bother them, and leave the door open.',
    'Do NOT use quotation marks. Just output the message directly.',
  ].join('\n');

  const fullSystemInstruction = SYSTEM_INSTRUCTION + '\n\n' + buildProspectContext(lead) + '\n\n' + taskInstruction;

  const model = genAI.getGenerativeModel({
    model: 'gemini-1.5-flash',
    systemInstruction: fullSystemInstruction,
    safetySettings: [
      { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
      { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
    ],
  });

  const result = await model.generateContent('Generate a follow-up message for this silent prospect.');
  return result.response.text();
}

// ─── Generate Personalized Welcome Message ──────────────────────────────────
export async function generateWelcomeMessage(lead: Lead): Promise<string> {
  const taskInstruction = [
    '## TASK',
    'Generate the FIRST WhatsApp icebreaker message for this prospect.',
    'It must be personalized using their data above.',
    'Keep it short, friendly, WhatsApp-style.',
    'Do NOT use quotation marks around the message.',
    'Just output the message text directly.',
  ].join('\n');

  const fullSystemInstruction = SYSTEM_INSTRUCTION + '\n\n' + buildProspectContext(lead) + '\n\n' + taskInstruction;

  const model = genAI.getGenerativeModel({
    model: 'gemini-1.5-flash',
    systemInstruction: fullSystemInstruction,
    safetySettings: [
      { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
      { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
    ],
  });

  const result = await model.generateContent('Generate the first outreach message for this prospect.');
  return result.response.text();
}

// ─── Send Message via Evolution API ─────────────────────────────────────────
export async function sendEvolutionMessage(remoteJid: string, text: string, instanceName?: string) {
  const instance = instanceName || process.env.EVOLUTION_INSTANCE_NAME || 'default_instance';
  const endpoint = EVO_API_URL + '/message/sendText/' + instance;

  try {
    await axios.post(
      endpoint,
      {
        number: remoteJid,
        options: { delay: 1200, presence: 'composing' },
        textMessage: { text },
      },
      {
        headers: {
          'apikey': EVO_API_KEY,
          'Content-Type': 'application/json',
        },
      }
    );
    console.log('Successfully sent message to ' + remoteJid + ' via Evolution API');
  } catch (error: any) {
    console.error('Failed to send Evolution API message', error?.response?.data || error.message);
  }
}

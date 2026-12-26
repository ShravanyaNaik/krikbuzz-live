import { GoogleGenAI } from '@google/genai';

if (!process.env.GEMINI_API_KEY) {
  throw new Error('GEMINI_API_KEY is missing. Check your .env file.');
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

// Separate quota protection for each AI feature
let askQuotaExceeded = false;
let commentaryQuotaExceeded = false;

// Limit live commentary API calls
let lastCommentaryRequest = 0;
const COMMENTARY_COOLDOWN_MS = 60 * 1000;

const QUOTA_MESSAGE =
  'Our AI assistant has temporarily reached its daily usage limit. Please try again later.';

const UNAVAILABLE_MESSAGE =
  'Our AI assistant is temporarily unavailable. Please try again later.';

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));


// ==========================================
// GEMINI AI MATCH ASSISTANT
// ==========================================

export async function askGemini(question, matchContext) {
  if (askQuotaExceeded) {
    return QUOTA_MESSAGE;
  }

  if (!question || typeof question !== 'string' || !question.trim()) {
    return 'Please enter a question about the match.';
  }

  const prompt = `
You are Krikbuzz AI, a cricket match assistant.

Rules:
- Answer using ONLY the supplied match data.
- Never invent scores, players, statistics or events.
- Do not assume missing information.
- If information is unavailable, say so clearly.
- Keep answers clear and concise.

Match data:
${JSON.stringify(matchContext)}

User question:
${question.trim()}
`;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-helium',
        contents: prompt
      });

      return response.text?.trim() ||
        'Sorry, I could not generate an answer.';

    } catch (error) {
      const status = Number(error.status || error.code);
      const message = String(error.message || '');

      if (
        status === 429 ||
        message.includes('RESOURCE_EXHAUSTED')
      ) {
        console.error('Gemini daily quota exhausted.');
        askQuotaExceeded = true;
        return QUOTA_MESSAGE;
      }

      if (status === 503 && attempt === 0) {
        console.log('Gemini temporarily unavailable. Retrying once...');
        await sleep(2000);
        continue;
      }

      console.error('Gemini API error:', message);
      return UNAVAILABLE_MESSAGE;
    }
  }

  return UNAVAILABLE_MESSAGE;
}


// ==========================================
// GEMINI LIVE BALL COMMENTARY
// ==========================================

export async function generateBallCommentary(ball) {
  if (commentaryQuotaExceeded) {
    return null;
  }

  const now = Date.now();

  // Request Gemini commentary at most once every 60 seconds
  if (now - lastCommentaryRequest < COMMENTARY_COOLDOWN_MS) {
    return null;
  }

  lastCommentaryRequest = now;

  try {
    const prompt = `
You are Krikbuzz AI, a professional live cricket commentator.

Generate exactly ONE short, natural cricket commentary sentence
for the delivery described below.

Strict rules:
- Use ONLY the supplied ball and match data.
- Never invent player names, team names, events, or statistics.
- Do not assume missing information.
- Reflect the actual runs, wicket, extras, and score accurately.
- Keep the commentary concise and suitable for a live cricket broadcast.
- Return only the commentary sentence.

Ball data:
${JSON.stringify(ball)}
`;

    const response = await ai.models.generateContent({
      model: 'gemini-helium',
      contents: prompt
    });

    const commentary = response.text?.trim();

    return commentary ? commentary.slice(0, 240) : null;

  } catch (error) {
    const status = Number(error.status || error.code);
    const message = String(error.message || '');

    if (
      status === 429 ||
      message.includes('RESOURCE_EXHAUSTED')
    ) {
      console.error('Gemini quota exhausted during live commentary.');
      commentaryQuotaExceeded = true;
      return null;
    }

    console.error('Gemini commentary error:', message);
    return null;
  }
}
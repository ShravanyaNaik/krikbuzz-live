
import { GoogleGenAI } from '@google/genai';

if (!process.env.GEMINI_API_KEY) {
  throw new Error('GEMINI_API_KEY is missing. Check your .env file.');
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

let quotaExceeded = false;

const QUOTA_MESSAGE =
  'Our AI assistant has temporarily reached its daily usage limit. Please try again later.';

const UNAVAILABLE_MESSAGE =
  'Our AI assistant is temporarily unavailable. Please try again later.';

const sleep = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

export async function askGemini(question, matchContext) {
  if (quotaExceeded) {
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
        model: 'gemini-3.8-flash',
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
        quotaExceeded = true;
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

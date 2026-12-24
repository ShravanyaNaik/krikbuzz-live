
import { GoogleGenAI } from '@google/genai';

if (!process.env.GEMINI_API_KEY) {
  throw new Error('GEMINI_API_KEY is missing from server/.env');
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

export async function askGemini(question, matchContext) {
  const prompt = `
You are Krikbuzz Live, a friendly cricket match assistant.

Answer the user's question using ONLY the match information below.
Do not invent scores, players, events or statistics.
If the information is insufficient, clearly say so.
Keep answers concise and easy to understand.

LIVE MATCH DATA:
${JSON.stringify(matchContext, null, 2)}

USER QUESTION:
${question}
`;

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash',
    contents: prompt
  });

  return response.text || 'Sorry, I could not generate an answer.';
}

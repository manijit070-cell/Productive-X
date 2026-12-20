const { GoogleGenAI } = require('@google/genai');

const GEMINI_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite'
];

/** Returns a configured GoogleGenAI client when a Gemini API key is available. */
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

/** Strips optional thinking tags/markdown code fences and parses a JSON response object. */
function parseGeminiJson(text) {
  const withoutThink = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const cleaned = withoutThink.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch (_) {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new SyntaxError('Invalid JSON response from Gemini');
  }
}

module.exports = {
  GEMINI_MODELS,
  getGeminiClient,
  parseGeminiJson
};

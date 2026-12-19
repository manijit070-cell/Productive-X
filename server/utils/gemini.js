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

/** Strips optional markdown code fences and parses a JSON response string. */
function parseGeminiJson(text) {
  const cleaned = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  return JSON.parse(cleaned);
}

module.exports = {
  GEMINI_MODELS,
  getGeminiClient,
  parseGeminiJson
};

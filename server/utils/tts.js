const { EdgeTTS } = require('@andresaya/edge-tts');

const DEFAULT_EDGE_VOICE = 'en-US-EmmaMultilingualNeural';

const CURATED_VOICES = [
  { id: 'en-US-EmmaMultilingualNeural', label: 'Emma — Natural Multilingual (Female)', lang: 'en', gender: 'Female', multilingual: true },
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew — Natural Multilingual (Male)', lang: 'en', gender: 'Male', multilingual: true },
  { id: 'en-US-AvaMultilingualNeural', label: 'Ava — Expressive Multilingual (Female)', lang: 'en', gender: 'Female', multilingual: true },
  { id: 'en-US-BrianMultilingualNeural', label: 'Brian — Warm Multilingual (Male)', lang: 'en', gender: 'Male', multilingual: true },
  { id: 'en-AU-WilliamMultilingualNeural', label: 'William — Australian Multilingual (Male)', lang: 'en', gender: 'Male', multilingual: true },
  { id: 'en-IN-NeerjaNeural', label: 'Neerja — Indian English (Female)', lang: 'en', gender: 'Female', multilingual: false },
  { id: 'en-IN-PrabhatNeural', label: 'Prabhat — Indian English (Male)', lang: 'en', gender: 'Male', multilingual: false },
  { id: 'en-GB-HollieNeural', label: 'Hollie — British English (Female)', lang: 'en', gender: 'Female', multilingual: false },
  { id: 'hi-IN-SwaraNeural', label: 'Swara — Hindi (Female)', lang: 'hi', gender: 'Female', multilingual: false },
  { id: 'hi-IN-MadhurNeural', label: 'Madhur — Hindi (Male)', lang: 'hi', gender: 'Male', multilingual: false },
  { id: 'es-ES-ElviraNeural', label: 'Elvira — Spanish (Female)', lang: 'es', gender: 'Female', multilingual: false },
  { id: 'fr-FR-YvetteNeural', label: 'Yvette — French (Female)', lang: 'fr', gender: 'Female', multilingual: false },
  { id: 'de-DE-TanjaNeural', label: 'Tanja — German (Female)', lang: 'de', gender: 'Female', multilingual: false },
  { id: 'ar-SA-ZariyahNeural', label: 'Zariyah — Arabic (Female)', lang: 'ar', gender: 'Female', multilingual: false },
  { id: 'pt-BR-ThalitaMultilingualNeural', label: 'Thalita — Portuguese Multilingual (Female)', lang: 'pt', gender: 'Female', multilingual: true },
  { id: 'ja-JP-NanamiNeural', label: 'Nanami — Japanese (Female)', lang: 'ja', gender: 'Female', multilingual: false },
  { id: 'ko-KR-HyunsuMultilingualNeural', label: 'Hyunsu — Korean Multilingual (Male)', lang: 'ko', gender: 'Male', multilingual: true },
  { id: 'zh-CN-XiaoxiaoNeural', label: 'Xiaoxiao — Chinese (Female)', lang: 'zh', gender: 'Female', multilingual: false },
  { id: 'it-IT-IsabellaNeural', label: 'Isabella — Italian (Female)', lang: 'it', gender: 'Female', multilingual: false }
];

const LANGUAGE_VOICE_MAP = {
  en: { Female: 'en-US-EmmaMultilingualNeural', Male: 'en-US-AndrewMultilingualNeural' },
  hi: { Female: 'hi-IN-SwaraNeural', Male: 'hi-IN-MadhurNeural' },
  es: { Female: 'es-ES-ElviraNeural', Male: 'es-ES-AlvaroNeural' },
  fr: { Female: 'fr-FR-YvetteNeural', Male: 'fr-FR-YvesNeural' },
  de: { Female: 'de-DE-TanjaNeural', Male: 'de-DE-ChristophNeural' },
  ar: { Female: 'ar-SA-ZariyahNeural', Male: 'ar-SA-HamedNeural' },
  pt: { Female: 'pt-BR-ThalitaMultilingualNeural', Male: 'pt-BR-AntonioNeural' },
  ja: { Female: 'ja-JP-NanamiNeural', Male: 'ja-JP-KeitaNeural' },
  ko: { Female: 'ko-KR-SunHiNeural', Male: 'ko-KR-HyunsuMultilingualNeural' },
  zh: { Female: 'zh-CN-XiaoxiaoNeural', Male: 'zh-CN-YunxiNeural' },
  it: { Female: 'it-IT-IsabellaNeural', Male: 'it-IT-DiegoNeural' },
  bn: { Female: 'bn-IN-TanishaaNeural', Male: 'bn-IN-BashkarNeural' },
  ta: { Female: 'ta-IN-PallaviNeural', Male: 'ta-IN-ValluvarNeural' },
  te: { Female: 'te-IN-ShrutiNeural', Male: 'te-IN-MohanNeural' },
  mr: { Female: 'mr-IN-AarohiNeural', Male: 'mr-IN-ManoharNeural' },
  gu: { Female: 'gu-IN-DhwaniNeural', Male: 'gu-IN-NiranjanNeural' },
  ur: { Female: 'ur-PK-UzmaNeural', Male: 'ur-PK-AsadNeural' },
  ru: { Female: 'ru-RU-SvetlanaNeural', Male: 'ru-RU-DmitryNeural' },
  tr: { Female: 'tr-TR-EmelNeural', Male: 'tr-TR-AhmetNeural' },
  id: { Female: 'id-ID-GadisNeural', Male: 'id-ID-ArdiNeural' },
  vi: { Female: 'vi-VN-HoaiMyNeural', Male: 'vi-VN-NamMinhNeural' },
  th: { Female: 'th-TH-PremwadeeNeural', Male: 'th-TH-NiwatNeural' },
  nl: { Female: 'nl-NL-ColetteNeural', Male: 'nl-NL-MaartenNeural' },
  pl: { Female: 'pl-PL-ZofiaNeural', Male: 'pl-PL-MarekNeural' }
};

/** Infers language code from Unicode script when an explicit language hint is absent. */
function inferLanguageFromText(text) {
  const s = String(text || '');
  if (/[\u0900-\u097F]/.test(s)) return 'hi';
  if (/[\u0600-\u06FF]/.test(s)) return 'ar';
  if (/[\u3040-\u30FF]/.test(s)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(s)) return 'ko';
  if (/[\u4E00-\u9FFF]/.test(s)) return 'zh';
  if (/[\u0980-\u09FF]/.test(s)) return 'bn';
  if (/[\u0B80-\u0BFF]/.test(s)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(s)) return 'te';
  if (/[\u0A80-\u0AFF]/.test(s)) return 'gu';
  if (/[\u0A00-\u0A7F]/.test(s)) return 'pa';
  if (/[\u0400-\u04FF]/.test(s)) return 'ru';
  return 'en';
}

function getPreferredGender(preferredVoice) {
  const v = String(preferredVoice || '');
  const found = CURATED_VOICES.find((item) => item.id === v);
  if (found) return found.gender;
  if (/(Andrew|Brian|William|Prabhat|Madhur|Hyunsu|Alvaro|Yves|Christoph|Hamed|Antonio|Keita|Yunxi|Diego|Dmitry|Oliver)/i.test(v)) {
    return 'Male';
  }
  return 'Female';
}

/** Picks the best natural human Edge Neural voice for the detected language and user gender preference. */
function resolveEdgeVoice(language, preferredVoice, text = '') {
  const rawLang = String(language || '').trim().toLowerCase();
  const baseLang = rawLang ? rawLang.split('-')[0] : inferLanguageFromText(text);
  const gender = getPreferredGender(preferredVoice);
  const validPreferred = CURATED_VOICES.some((item) => item.id === preferredVoice) ? preferredVoice : null;

  if (!baseLang || baseLang === 'en') {
    if (validPreferred && (validPreferred.startsWith('en-') || validPreferred.includes('Multilingual'))) {
      return validPreferred;
    }
    return LANGUAGE_VOICE_MAP.en[gender] || DEFAULT_EDGE_VOICE;
  }

  const mapped = LANGUAGE_VOICE_MAP[baseLang];
  if (mapped) {
    return mapped[gender] || mapped.Female;
  }

  // Fallback to a MultilingualNeural voice that adapts across languages naturally
  if (validPreferred && validPreferred.includes('Multilingual')) {
    return validPreferred;
  }
  return LANGUAGE_VOICE_MAP.en[gender] || DEFAULT_EDGE_VOICE;
}

/** Synthesizes natural MP3 speech audio via Microsoft Edge Neural TTS with one retry. */
async function synthesizeSpeechBuffer(text, { language = '', voice = '' } = {}) {
  const cleanText = String(text || '').replace(/<[^>]*>?/gm, '').trim().slice(0, 1500);
  if (!cleanText) {
    throw new Error('No text provided for speech synthesis.');
  }

  const selectedVoice = resolveEdgeVoice(language, voice, cleanText);
  const candidates = selectedVoice === DEFAULT_EDGE_VOICE ? [selectedVoice] : [selectedVoice, DEFAULT_EDGE_VOICE];
  let lastError = null;

  for (const candidateVoice of candidates) {
    try {
      const tts = new EdgeTTS();
      const result = await tts.generate(cleanText, candidateVoice, { timeout: 6000 });
      if (!result?.audio || result.audio.length === 0) {
        throw new Error('TTS returned empty audio buffer');
      }
      return {
        buffer: Buffer.from(result.audio),
        voice: candidateVoice,
        contentType: 'audio/mpeg'
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('TTS synthesis failed');
}

module.exports = {
  DEFAULT_EDGE_VOICE,
  CURATED_VOICES,
  inferLanguageFromText,
  resolveEdgeVoice,
  synthesizeSpeechBuffer
};

const WAKE_WORD_REGEX = /\b(?:(?:hey|hi|ok|okay|hello|yo|a)\s+)?(sage|saige|seige|sedge|sayge|saj|saje|saij)\b|\b(?:hey|hi|ok|okay|hello|yo)\s+(say|page|stage|cage|gauge|save|serge|said)\b/i;

const CANCEL_COMMAND_REGEX = /^(?:stop\s+listening|go\s+to\s+sleep|never\s*mind|cancel|dismiss|sleep|quiet|stop)$/i;

const FAREWELL_COMMAND_REGEX = /^(?:(?:ok|okay|alright|all\s+right|well|thanks|thank\s+you|thanks\s+a\s+lot|thank\s+you\s+so\s+much|got\s+it|cool|great|awesome|no|nope|nah|hey|hi)[\s,!.]*)*(?:bye(?:\s+bye)?|good\s*bye|good\s*night|see\s+(?:you|ya)(?:\s+(?:later|soon|tomorrow))?|catch\s+you\s+later|talk\s+to\s+you\s+later|ttyl|take\s+care|cya|peace\s+out|i'?m\s+done|i\s+am\s+done|we'?re\s+done|that'?s\s+(?:all|it)|that\s+is\s+all|nothing\s+else|you\s+(?:can|may)\s+(?:go|leave|stop|close)(?:\s+now)?|go\s+away|exit|close(?:\s+sage)?|sign\s+off|power\s+off|shut\s+down)(?:[\s,!.]*(?:sage|thanks|thank\s+you|for\s+now|now|please|buddy|friend))*[.!?]*$/i;

/**
 * Word-boundary wake-word detector for "Sage" (and close speech-to-text variants).
 * Avoids false positives on substrings like "today", "yesterday", or "message".
 */
export function detectWakeWord(rawTranscript) {
  const transcript = String(rawTranscript || '').trim();
  if (!transcript) {
    return { matched: false, wakeWord: null, command: '' };
  }

  const match = WAKE_WORD_REGEX.exec(transcript);
  if (!match) {
    return { matched: false, wakeWord: null, command: transcript };
  }

  const matchedText = match[0];
  const wakeWord = (match[1] || match[2] || '').toLowerCase();
  const afterIndex = match.index + matchedText.length;
  const command = transcript
    .slice(afterIndex)
    .replace(/^[\s,.:;!?-]+/, '')
    .trim();

  return { matched: true, wakeWord, command };
}

/**
 * Returns true if the spoken command asks Sage to cancel or go back to sleep.
 */
export function isCancelCommand(rawText) {
  const text = String(rawText || '').trim().replace(/[.!?]+$/, '');
  return CANCEL_COMMAND_REGEX.test(text);
}

/**
 * Returns true if the spoken command is a farewell or dismissal telling Sage to go.
 */
export function isFarewellCommand(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return false;
  return FAREWELL_COMMAND_REGEX.test(text);
}

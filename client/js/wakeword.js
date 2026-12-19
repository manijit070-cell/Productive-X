const WAKE_WORD_REGEX = /\b(?:(?:hey|hi|ok|okay|hello|yo)\s+)?(sage|saige|seige|sedge|sayge|page|stage|cage|gauge)\b|\b(?:hey|hi|ok|okay)\s+(say)\b/i;

const CANCEL_COMMAND_REGEX = /^(?:stop\s+listening|go\s+to\s+sleep|never\s*mind|cancel|dismiss|sleep|quiet|stop)$/i;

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

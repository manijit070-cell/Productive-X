import { api } from './api.js';
import { showToast } from './components/ui.js';
import { detectWakeWord, isCancelCommand, isFarewellCommand } from './wakeword.js';

export function initAI() {
  const botIcon = document.getElementById('ai-chat-bot-icon');
  const chatPanel = document.getElementById('ai-chat-panel');
  const closeChat = document.getElementById('btn-close-chat');
  const bubbleMsg = document.getElementById('ai-chat-bubble-msg');
  const sendBtn = document.getElementById('ai-chat-send');
  const chatInput = document.getElementById('ai-chat-input');
  const messagesDiv = document.getElementById('ai-chat-messages');
  const micBtn = document.getElementById('ai-chat-mic');
  const wakeToggleBtn = document.getElementById('btn-toggle-wakeword');
  const wakeStatusLabel = document.getElementById('wakeword-status-label');
  const muteToggleBtn = document.getElementById('btn-toggle-mute');
  const clearChatBtn = document.getElementById('btn-clear-chat');
  const siriOverlay = document.getElementById('siri-overlay');
  const siriText = document.getElementById('siri-text');
  const siriStateLabel = document.getElementById('siri-state-label');

  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
  const isAndroid = /Android/i.test(navigator.userAgent || '');

  let isListening = false;
  let isRecognitionStarting = false;
  let lastStartHadGesture = false;
  let manualVoice = false;
  let isSpeaking = false;
  let isSubmitting = false;
  let isVoiceSession = false;
  let wakeWordTriggered = false;
  let micStartedOnce = false;
  let hasUserGesture = Boolean(typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive);
  let detachGestureListeners = null;
  let conversationPhase = 'idle'; // 'idle' | 'listening_command' | 'processing' | 'speaking' | 'grace_wait' | 'grace_listening' | 'asking_help' | 'awaiting_help_reply' | 'listening_help_reply'
  let sessionLanguage = 'en';
  let recognition = null;
  let manualVoiceTimeout = null;
  let graceTimeout = null;
  let noReplyTimeout = null;
  let overlayHideTimeout = null;
  let speechTimeout = null;
  let speechSafetyTimeout = null;
  let currentUtterance = null;
  let currentAudioUrl = null;
  let activeSpeechToken = 0;
  let activeCommandToken = 0;
  let activeAudioRecorder = null;
  let activeCaptureToken = 0;
  let isAudioRecording = false;
  let audioUnlocked = false;
  let sharedAudioCtx = null;
  const ttsBlobCache = new Map();
  let restartTimeout = null;
  let recognitionStartGuard = null;
  let typewriterInterval = null;
  const sageAudio = typeof Audio !== 'undefined' ? new Audio() : null;
  const SILENT_WAV_DATA_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
  const GRACE_WAIT_MS = 1500;
  const HELP_REPLY_TIMEOUT_MS = 2800;
  const MIC_RESTART_DELAY_MS = 120;

  const LOCALIZED_HELP_PROMPTS = {
    en: 'Do you need any other help?',
    hi: 'क्या आपको कोई और मदद चाहिए?',
    es: '¿Necesitas alguna otra ayuda?',
    fr: "Avez-vous besoin d'autre chose ?",
    de: 'Brauchst du noch weitere Hilfe?',
    pt: 'Precisa de mais alguma ajuda?',
    ar: 'هل تحتاج إلى أي مساعدة أخرى؟',
    ja: '他に何かお手伝いできることはありますか？',
    ko: '다른 도움이 필요하신가요?',
    zh: '还需要其他帮助吗？',
    it: 'Hai bisogno di altro aiuto?',
    bn: 'আপনার কি আর কোনো সাহায্য লাগবে?',
    ta: 'உங்களுக்கு வேறு ஏதாவது உதவி தேவையா?',
    te: 'మీకు ఇంకేమైనా సహాయం కావాలా?',
    mr: 'तुम्हाला आणखी काही मदत हवी आहे का?'
  };

  const LOCALIZED_GOODBYES = {
    en: 'Goodbye!',
    hi: 'अलविदा!',
    es: '¡Adiós!',
    fr: 'Au revoir !',
    de: 'Auf Wiedersehen!',
    pt: 'Tchau!',
    ar: 'مع السلامة!',
    ja: 'さようなら！',
    ko: '안녕히 가세요!',
    zh: '再见！',
    it: 'Arrivederci!',
    bn: 'বিদায়!',
    ta: 'போய் வருகிறேன்!',
    te: 'వీడ్కోలు!',
    mr: 'निरोप घेतो!'
  };

  function getLocalizedPhrase(map, lang) {
    const code = String(lang || 'en').toLowerCase().split('-')[0];
    return map[code] || map.en;
  }

  function stopSpeechPlayback() {
    activeSpeechToken++;
    if (currentUtterance) {
      currentUtterance.onstart = null;
      currentUtterance.onend = null;
      currentUtterance.onerror = null;
      currentUtterance = null;
    }
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    if (sageAudio) {
      sageAudio.onplaying = null;
      sageAudio.onended = null;
      sageAudio.onerror = null;
      try {
        sageAudio.pause();
        sageAudio.removeAttribute('src');
        sageAudio.load();
      } catch (_) {}
    }
    if (currentAudioUrl) {
      try { URL.revokeObjectURL(currentAudioUrl); } catch (_) {}
      currentAudioUrl = null;
    }
  }

  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
        if (sharedAudioCtx.state === 'suspended') {
          sharedAudioCtx.resume().catch(() => {});
        }
      }
    } catch (_) {}
    if (sageAudio && !isSpeaking) {
      try {
        sageAudio.muted = true;
        sageAudio.src = SILENT_WAV_DATA_URI;
        const p = sageAudio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            sageAudio.pause();
            sageAudio.muted = false;
            sageAudio.removeAttribute('src');
          }).catch(() => {
            sageAudio.muted = false;
          });
        } else {
          sageAudio.muted = false;
        }
      } catch (_) {
        sageAudio.muted = false;
      }
    }
  }

  function base64ToBlob(base64, mimeType = 'audio/mpeg') {
    const bin = atob(base64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  function prefetchTts(text, language) {
    if (voiceMuted || !sageAudio || typeof api.synthesizeSpeech !== 'function') return;
    const voice = localStorage.getItem('ai_preferred_voice') || 'en-US-EmmaMultilingualNeural';
    const key = `${language || 'en'}|${voice}|${text}`;
    if (ttsBlobCache.has(key)) return;
    api.synthesizeSpeech(text, language, voice)
      .then((blob) => {
        if (ttsBlobCache.size > 16) ttsBlobCache.clear();
        ttsBlobCache.set(key, blob);
      })
      .catch(() => {});
  }

  let wakeWordEnabled = localStorage.getItem('sage_wakeword_enabled') !== 'false';
  let voiceMuted = localStorage.getItem('sage_voice_muted') === 'true';
  let chatHistory = [];

  function syncHeaderButtons() {
    if (wakeToggleBtn) {
      wakeToggleBtn.classList.toggle('active', wakeWordEnabled);
    }
    if (wakeStatusLabel) {
      wakeStatusLabel.textContent = wakeWordEnabled ? 'Wake ON' : 'Wake OFF';
    }
    if (muteToggleBtn) {
      muteToggleBtn.classList.toggle('active', !voiceMuted);
      muteToggleBtn.innerHTML = voiceMuted
        ? '<i class="fa-solid fa-volume-xmark"></i>'
        : '<i class="fa-solid fa-volume-high"></i>';
    }
  }
  syncHeaderButtons();

  function addWelcomeMessageIfEmpty() {
    if (messagesDiv && messagesDiv.children.length === 0) {
      appendChatMessage(
        'assistant',
        'Hi! I am Sage. Say "Hey Sage" or type a command — I can manage tasks, habits, goals, expenses, notes, Pomodoro, fitness, and automations.'
      );
    }
  }

  function playBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      function playTone(freq, startTime, duration) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, startTime);

        gain.gain.setValueAtTime(0, startTime);
        gain.gain.linearRampToValueAtTime(0.03, startTime + 0.03);
        const holdEnd = Math.max(startTime + 0.03, startTime + duration - 0.15);
        gain.gain.setValueAtTime(0.03, holdEnd);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

        osc.start(startTime);
        osc.stop(startTime + duration);
      }

      const now = ctx.currentTime;
      playTone(329.63, now, 0.22);
      playTone(440.00, now + 0.06, 0.22);
      playTone(523.25, now + 0.12, 0.28);
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 600);
    } catch (_) {}
  }

  function showOverlay(text, state = 'listening', hasSpeech = false, durationSec = 0) {
    if (!siriOverlay) return;
    siriOverlay.className = `active ${state}${hasSpeech ? ' has-speech' : ''}`;

    if (siriStateLabel) {
      if (state === 'processing') siriStateLabel.textContent = 'Thinking';
      else if (state === 'speaking') siriStateLabel.textContent = 'Sage Speaking';
      else siriStateLabel.textContent = hasSpeech ? 'Hearing You' : 'Listening';
    }

    if (text && siriText) {
      clearInterval(typewriterInterval);
      if (state === 'speaking') {
        siriText.textContent = '';
        const words = text.split(' ');
        const msPerWord = durationSec > 0 && words.length > 0
          ? Math.max(85, Math.min(260, Math.floor((durationSec * 900) / words.length)))
          : 190;
        let i = 0;
        typewriterInterval = setInterval(() => {
          if (i < words.length) {
            siriText.textContent += (i > 0 ? ' ' : '') + words[i];
            siriText.scrollTop = siriText.scrollHeight;
            i++;
          } else {
            clearInterval(typewriterInterval);
          }
        }, msPerWord);
      } else {
        siriText.textContent = text;
      }
    }
  }

  function hideOverlay() {
    if (siriOverlay) siriOverlay.className = '';
    clearInterval(typewriterInterval);
  }

  function clearConversationTimers() {
    clearTimeout(manualVoiceTimeout);
    clearTimeout(graceTimeout);
    clearTimeout(noReplyTimeout);
    clearTimeout(overlayHideTimeout);
    clearTimeout(speechTimeout);
    clearTimeout(speechSafetyTimeout);
  }

  function normalizeReply(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^\w\s']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isDeclineReply(text) {
    const norm = normalizeReply(text);
    if (!norm) return false;
    const declinePatterns = [
      /^(no|nope|nah|na|not really|nothing|nothing else|all good|that'?s all|that is all|no thanks|no thank you|no need)(\s+(sage|thanks|thank you|for now|i'?m good|im good|i am good))?$/,
      /^(no,?\s*)?(i'?m|im|i am)\s+(good|fine|done|okay|ok|all set)(\s+(thanks|thank you))?$/,
      /^(no|nope|nah),?\s+(i\s+(don'?t|do not)|not right now|all good|nothing|that'?s it).*$/,
      /^(that'?s\s+it|all\s+set|we'?re\s+good|were\s+good)(\s+(thanks|thank you))?$/,
      /^(no gracias|no muchas gracias|nada más|nada mas|eso es todo|estoy bien|non merci|rien d'autre|c'est tout|nein danke|nichts weiter|alles gut|nahi|nahin|kuch nahi|bas|bas itna hi|theek hai|नहीं|नहीं धन्यवाद|कुछ नहीं|बस इतना ही|いいえ|大丈夫です|아니요|괜찮아요|لا|لا شكرا|não obrigado|nao obrigado|non grazie|niente altro)$/
    ];
    return declinePatterns.some((re) => re.test(norm));
  }

  function isBareAffirmative(text) {
    const norm = normalizeReply(text);
    return /^(yes|yeah|yep|yup|sure|ok|okay|please|yes please|uh huh|go ahead)$/.test(norm);
  }

  function looksLikeFarewellReply(text) {
    const norm = normalizeReply(text);
    return /^(?:good\s*bye|bye(?:\s+bye)?|see\s+(?:you|ya)|take\s+care|good\s*night|catch\s+you\s+later|talk\s+to\s+you\s+later|have\s+a\s+(?:great|good|wonderful|nice)\s+(?:day|evening|night|one))\b/i.test(norm);
  }

  function canRecordAudio() {
    return Boolean(
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof window.MediaRecorder !== 'undefined'
    );
  }

  function stopAudioCapture({ discard = true } = {}) {
    activeCaptureToken++;
    if (!activeAudioRecorder) return;
    const ctrl = activeAudioRecorder;
    activeAudioRecorder = null;
    isAudioRecording = false;
    ctrl.stop(discard);
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to encode audio'));
      reader.readAsDataURL(blob);
    });
  }

  async function startActiveAudioCapture({
    maxWaitForSpeechMs = 8000,
    onSpeechDetected = null,
    onSilenceTimeout = null
  } = {}) {
    if (!canRecordAudio() || isSpeaking || isSubmitting) return false;
    stopAudioCapture({ discard: true });
    const myCaptureId = ++activeCaptureToken;

    try {
      recognition?.abort();
    } catch (_) {}

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (_) {
      return false;
    }

    if (myCaptureId !== activeCaptureToken || isSpeaking || isSubmitting || conversationPhase === 'idle') {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }

    isAudioRecording = true;
    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const selectedMime = mimeCandidates.find((m) => {
      try { return window.MediaRecorder.isTypeSupported(m); } catch (_) { return false; }
    }) || '';

    const recorder = selectedMime
      ? new window.MediaRecorder(stream, { mimeType: selectedMime })
      : new window.MediaRecorder(stream);

    const chunks = [];
    let stopped = false;
    let discardCapture = false;
    let heardSpeech = false;
    let consecutiveSpeechFrames = 0;
    let silenceMs = 0;
    let elapsedMs = 0;
    let ambientSamples = [];
    let speechThreshold = 0.014;
    let vadSource = null;
    let vadInterval = null;
    let maxCapTimeout = null;

    const cleanupResources = () => {
      clearInterval(vadInterval);
      clearTimeout(maxCapTimeout);
      try { vadSource?.disconnect(); } catch (_) {}
      stream.getTracks().forEach((t) => t.stop());
    };

    const stopFn = (discard = false) => {
      if (stopped) return;
      stopped = true;
      discardCapture = discard;
      isAudioRecording = false;
      clearInterval(vadInterval);
      clearTimeout(maxCapTimeout);
      try {
        if (recorder.state !== 'inactive') recorder.stop();
        else cleanupResources();
      } catch (_) {
        cleanupResources();
      }
    };

    activeAudioRecorder = { stop: stopFn };

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = async () => {
      cleanupResources();
      if (activeAudioRecorder?.stop === stopFn) {
        activeAudioRecorder = null;
      }
      isAudioRecording = false;

      if (discardCapture || !heardSpeech || chunks.length === 0) {
        return;
      }

      const finalMime = recorder.mimeType || selectedMime || 'audio/webm';
      const blob = new Blob(chunks, { type: finalMime });
      if (blob.size < 400) return;

      try {
        const audioBase64 = await blobToBase64(blob);
        submitAudioCommand(audioBase64, finalMime);
      } catch (_) {
        resetVoiceSession();
      }
    };

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
        if (sharedAudioCtx.state === 'suspended') {
          await sharedAudioCtx.resume();
        }
        if (myCaptureId !== activeCaptureToken || stopped) {
          stopFn(true);
          return false;
        }
        vadSource = sharedAudioCtx.createMediaStreamSource(stream);
        const analyser = sharedAudioCtx.createAnalyser();
        analyser.fftSize = 512;
        vadSource.connect(analyser);
        const data = new Float32Array(analyser.fftSize);

        vadInterval = setInterval(() => {
          if (stopped) return;
          elapsedMs += 50;
          analyser.getFloatTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
          const rms = Math.sqrt(sum / data.length);

          if (!heardSpeech && ambientSamples.length < 2) {
            ambientSamples.push(rms);
            const avg = ambientSamples.reduce((a, b) => a + b, 0) / ambientSamples.length;
            speechThreshold = Math.min(0.05, Math.max(0.012, avg * 2.3));
          }

          if (!heardSpeech) {
            if (rms > speechThreshold) {
              consecutiveSpeechFrames++;
              if (consecutiveSpeechFrames >= 2) {
                heardSpeech = true;
                silenceMs = 0;
                onSpeechDetected?.();
                showOverlay('Listening...', 'listening', true);
              }
            } else {
              consecutiveSpeechFrames = 0;
            }

            if (!heardSpeech && elapsedMs >= maxWaitForSpeechMs) {
              stopFn(true);
              onSilenceTimeout?.();
            }
          } else {
            if (rms <= speechThreshold) {
              silenceMs += 50;
              if (silenceMs >= 650) {
                stopFn(false);
              }
            } else {
              silenceMs = 0;
            }
          }
        }, 50);
      }
    } catch (_) {
      setTimeout(() => {
        if (!stopped && !heardSpeech) {
          stopFn(true);
          onSilenceTimeout?.();
        }
      }, maxWaitForSpeechMs);
    }

    maxCapTimeout = setTimeout(() => {
      if (!stopped) stopFn(!heardSpeech);
    }, Math.max(maxWaitForSpeechMs + 1000, 9500));

    recorder.start();
    return true;
  }

  function resetVoiceSession() {
    wakeWordTriggered = false;
    manualVoice = false;
    isVoiceSession = false;
    conversationPhase = 'idle';
    clearConversationTimers();
    stopAudioCapture({ discard: true });
    if (!isListening && micBtn) micBtn.style.color = 'var(--text-muted)';
    hideOverlay();
  }

  function exitSageSession() {
    activeCommandToken++;
    isSubmitting = false;
    isSpeaking = false;
    if (botIcon) botIcon.classList.remove('ai-processing', 'ai-speaking');
    stopSpeechPlayback();
    resetVoiceSession();
    if (chatPanel) chatPanel.style.display = 'none';
    if (bubbleMsg) bubbleMsg.style.display = 'none';
    if (chatInput && document.activeElement === chatInput) chatInput.blur();
  }

  function shouldUseAudioCapture() {
    return canRecordAudio() && (!SpeechRecognitionCtor || Boolean(window.hasMicPermissionError) || (sessionLanguage && sessionLanguage !== 'en'));
  }

  function activateListeningMode(durationMs = 9000, promptText = 'Listening... speak your command') {
    clearConversationTimers();
    stopAudioCapture({ discard: true });
    isVoiceSession = true;
    manualVoice = true;
    conversationPhase = 'listening_command';
    if (micBtn) micBtn.style.color = 'var(--success-color)';
    showOverlay(promptText, 'listening');

    if (shouldUseAudioCapture()) {
      startActiveAudioCapture({
        maxWaitForSpeechMs: durationMs,
        onSpeechDetected: () => {
          clearTimeout(manualVoiceTimeout);
        },
        onSilenceTimeout: () => {
          if (conversationPhase === 'listening_command') {
            resetVoiceSession();
            scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
          }
        }
      }).then((started) => {
        if (!started && conversationPhase === 'listening_command') {
          scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
          manualVoiceTimeout = setTimeout(resetVoiceSession, durationMs);
        }
      });
      return;
    }

    scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
    manualVoiceTimeout = setTimeout(() => {
      resetVoiceSession();
    }, durationMs);
  }

  function safeStartRecognition(withGesture = false) {
    if (!SpeechRecognitionCtor || isListening || isRecognitionStarting || isSpeaking || isSubmitting || isAudioRecording) {
      return false;
    }
    if (withGesture) {
      hasUserGesture = true;
      window.hasMicPermissionError = false;
    }
    lastStartHadGesture = Boolean(withGesture || hasUserGesture);
    isRecognitionStarting = true;
    clearTimeout(recognitionStartGuard);
    recognitionStartGuard = setTimeout(() => {
      if (isRecognitionStarting && !isListening) {
        isRecognitionStarting = false;
      }
    }, 2000);
    try {
      if (!recognition) initSpeechEngine();
      recognition.start();
      return true;
    } catch (_) {
      initSpeechEngine();
      try {
        recognition.start();
        return true;
      } catch (_) {
        clearTimeout(recognitionStartGuard);
        isRecognitionStarting = false;
        return false;
      }
    }
  }

  function scheduleRecognitionRestart(delayMs = 450) {
    const shouldKeepListening = wakeWordEnabled || manualVoice || wakeWordTriggered || isVoiceSession;
    if (!SpeechRecognitionCtor || !shouldKeepListening || isListening || isRecognitionStarting || isSpeaking || isSubmitting || isAudioRecording || window.hasMicPermissionError) {
      return;
    }
    clearTimeout(restartTimeout);
    restartTimeout = setTimeout(() => {
      const stillShouldListen = wakeWordEnabled || manualVoice || wakeWordTriggered || isVoiceSession;
      if (isListening || isRecognitionStarting || isSpeaking || isSubmitting || isAudioRecording || !stillShouldListen || window.hasMicPermissionError) return;
      safeStartRecognition(hasUserGesture);
    }, delayMs);
  }

  function startHelpReplyWindow() {
    clearConversationTimers();
    isVoiceSession = true;
    manualVoice = true;
    conversationPhase = 'awaiting_help_reply';
    if (micBtn) micBtn.style.color = 'var(--success-color)';
    showOverlay(null, 'listening');

    const onTimeout = () => {
      if (conversationPhase === 'awaiting_help_reply') {
        resetVoiceSession();
        scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
      }
    };

    if (shouldUseAudioCapture()) {
      startActiveAudioCapture({
        maxWaitForSpeechMs: HELP_REPLY_TIMEOUT_MS,
        onSpeechDetected: () => {
          clearTimeout(noReplyTimeout);
          conversationPhase = 'listening_help_reply';
        },
        onSilenceTimeout: onTimeout
      }).then((started) => {
        if (!started && conversationPhase === 'awaiting_help_reply') {
          scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
          noReplyTimeout = setTimeout(onTimeout, HELP_REPLY_TIMEOUT_MS + MIC_RESTART_DELAY_MS);
        }
      });
      return;
    }

    scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
    noReplyTimeout = setTimeout(onTimeout, HELP_REPLY_TIMEOUT_MS + MIC_RESTART_DELAY_MS);
  }

  function startGraceWait() {
    clearConversationTimers();
    isVoiceSession = true;
    manualVoice = true;
    conversationPhase = 'grace_wait';
    if (micBtn) micBtn.style.color = 'var(--success-color)';
    showOverlay(null, 'listening');

    const askHelp = () => {
      if (conversationPhase !== 'grace_wait') return;
      const helpPrompt = getLocalizedPhrase(LOCALIZED_HELP_PROMPTS, sessionLanguage);
      conversationPhase = 'asking_help';
      manualVoice = false;
      if (voiceMuted) {
        showOverlay(helpPrompt, 'listening');
        startHelpReplyWindow();
        return;
      }
      isSpeaking = true;
      try { recognition?.abort(); } catch (_) {}
      speakContent(helpPrompt, { mode: 'help_prompt', followUp: false, isVoice: true, language: sessionLanguage });
    };

    if (shouldUseAudioCapture()) {
      startActiveAudioCapture({
        maxWaitForSpeechMs: GRACE_WAIT_MS,
        onSpeechDetected: () => {
          clearTimeout(graceTimeout);
          conversationPhase = 'grace_listening';
        },
        onSilenceTimeout: askHelp
      }).then((started) => {
        if (!started && conversationPhase === 'grace_wait') {
          scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
          graceTimeout = setTimeout(askHelp, GRACE_WAIT_MS + MIC_RESTART_DELAY_MS);
        }
      });
      return;
    }

    scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
    graceTimeout = setTimeout(askHelp, GRACE_WAIT_MS + MIC_RESTART_DELAY_MS);
  }

  // Toggle Chat Panel
  if (botIcon) {
    botIcon.onclick = () => {
      const opening = chatPanel.style.display !== 'flex';
      chatPanel.style.display = opening ? 'flex' : 'none';
      if (bubbleMsg) bubbleMsg.style.display = 'none';
      if (opening) {
        addWelcomeMessageIfEmpty();
        scrollToBottom();
      }
    };
  }
  if (closeChat) {
    closeChat.onclick = () => {
      exitSageSession();
      scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
    };
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const panelOpen = chatPanel && chatPanel.style.display === 'flex';
    const overlayOpen = siriOverlay && siriOverlay.classList.contains('active');
    const voiceActive = manualVoice || wakeWordTriggered || isSpeaking || isSubmitting || isAudioRecording || conversationPhase !== 'idle';
    if (panelOpen || overlayOpen || voiceActive) {
      e.preventDefault();
      exitSageSession();
      scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
    }
  });

  if (clearChatBtn) {
    clearChatBtn.onclick = () => {
      chatHistory = [];
      if (messagesDiv) messagesDiv.innerHTML = '';
      addWelcomeMessageIfEmpty();
    };
  }

  if (muteToggleBtn) {
    muteToggleBtn.onclick = () => {
      voiceMuted = !voiceMuted;
      localStorage.setItem('sage_voice_muted', String(voiceMuted));
      if (voiceMuted) {
        stopSpeechPlayback();
        isSpeaking = false;
        hideOverlay();
      }
      syncHeaderButtons();
      showToast(voiceMuted ? 'Sage voice muted' : 'Sage voice unmuted');
    };
  }

  if (wakeToggleBtn) {
    wakeToggleBtn.onclick = () => {
      hasUserGesture = true;
      wakeWordEnabled = !wakeWordEnabled;
      localStorage.setItem('sage_wakeword_enabled', String(wakeWordEnabled));
      syncHeaderButtons();

      if (!wakeWordEnabled) {
        resetVoiceSession();
        clearTimeout(restartTimeout);
        try { recognition?.abort(); } catch (_) {}
        showToast('Wake word paused (use mic button anytime)');
      } else if (SpeechRecognitionCtor) {
        window.hasMicPermissionError = false;
        scheduleRecognitionRestart(150);
        showToast('Wake word "Hey Sage" enabled');
      }
    };
  }

  // Quick Prompt Chips
  document.querySelectorAll('.ai-quick-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const cmd = chip.getAttribute('data-cmd');
      if (cmd) processCommand(cmd, false);
    });
  });

  function submitAudioCommand(audioBase64, audioMimeType) {
    clearConversationTimers();
    const fromHelpReply = conversationPhase === 'awaiting_help_reply' || conversationPhase === 'listening_help_reply';
    const fromGraceWait = conversationPhase === 'grace_wait' || conversationPhase === 'grace_listening';

    wakeWordTriggered = false;
    manualVoice = false;
    isSubmitting = true;
    conversationPhase = 'processing';

    if (botIcon) botIcon.classList.add('ai-processing');
    showOverlay('Thinking...', 'processing');

    processCommand('', true, { audioBase64, audioMimeType, fromHelpReply, fromGraceWait });
  }

  function submitVoiceCommand(cmd) {
    const cleaned = String(cmd || '').trim();
    clearConversationTimers();

    if (!cleaned) {
      if (conversationPhase === 'awaiting_help_reply' || conversationPhase === 'listening_help_reply') {
        return;
      }
      activateListeningMode();
      return;
    }

    const inHelpReply = conversationPhase === 'awaiting_help_reply' || conversationPhase === 'listening_help_reply';

    if (isFarewellCommand(cleaned)) {
      wakeWordTriggered = false;
      manualVoice = false;
      conversationPhase = 'farewell';
      if (inHelpReply && voiceMuted) {
        try { recognition?.abort(); } catch (_) {}
        resetVoiceSession();
        return;
      }
      isSpeaking = true;
      try { recognition?.abort(); } catch (_) {}
      const byeMsg = getLocalizedPhrase(LOCALIZED_GOODBYES, sessionLanguage);
      appendChatMessage('user', cleaned);
      appendChatMessage('assistant', byeMsg);
      speakContent(byeMsg, { mode: 'farewell', followUp: false, isVoice: true, language: sessionLanguage });
      return;
    }

    if (isCancelCommand(cleaned) || (inHelpReply && isDeclineReply(cleaned)) || (conversationPhase === 'grace_listening' && isDeclineReply(cleaned))) {
      resetVoiceSession();
      showToast('Sage listening closed');
      return;
    }

    if (inHelpReply && isBareAffirmative(cleaned)) {
      activateListeningMode();
      try { recognition?.abort(); } catch (_) {}
      return;
    }

    wakeWordTriggered = false;
    manualVoice = false;
    isSubmitting = true;
    conversationPhase = 'processing';

    if (botIcon) botIcon.classList.add('ai-processing');
    showOverlay(cleaned, 'processing');

    try { recognition.abort(); } catch (_) {}
    processCommand(cleaned, true);
  }

  function initSpeechEngine() {
    if (!SpeechRecognitionCtor) return;

    if (recognition) {
      recognition.onend = null;
      recognition.onerror = null;
      recognition.onresult = null;
      try { recognition.abort(); } catch (_) {}
    }

    recognition = new SpeechRecognitionCtor();
    recognition.continuous = !isAndroid; // Continuous on desktop avoids dropping commands right after "Hey Sage"
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      clearTimeout(recognitionStartGuard);
      isListening = true;
      isRecognitionStarting = false;
      micStartedOnce = true;
      window.hasMicPermissionError = false;
      detachGestureListeners?.();
      if (botIcon) botIcon.style.boxShadow = '0 0 20px rgba(52, 211, 153, 0.6)';
      if (micBtn && (manualVoice || wakeWordTriggered)) {
        micBtn.style.color = 'var(--success-color)';
      }
    };

    recognition.onresult = (event) => {
      if (isSpeaking || isSubmitting) return;

      let transcript = '';
      let isFinal = false;

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        transcript += event.results[i][0].transcript;
        if (event.results[i].isFinal) isFinal = true;
      }

      transcript = transcript.trim();
      if (!transcript) return;

      const detected = detectWakeWord(transcript);
      const hasLeadingWake = detected.matched && (
        /^(?:(?:um|uh|ah|so)\s+)?(?:(?:hey|hi|ok|okay|hello|yo|a)\s+)?(?:sage|saige|seige|sedge|sayge|saj|saje|saij)\b/i.test(transcript) ||
        /^(?:(?:um|uh|ah|so)\s+)?(?:hey|hi|ok|okay|hello|yo)\s+(?:say|page|stage|cage|gauge|save|serge|said)\b/i.test(transcript)
      );
      const wakeResult = !manualVoice || hasLeadingWake
        ? detected
        : { matched: false, wakeWord: null, command: transcript };

      if (wakeResult.matched && (wakeWordEnabled || manualVoice)) {
        if (!wakeWordTriggered && !manualVoice) {
          wakeWordTriggered = true;
          playBeep();
        }
        if (!manualVoice) {
          activateListeningMode();
        }
      }

      if (manualVoice || wakeWordTriggered) {
        const command = wakeResult.matched ? wakeResult.command : transcript;
        if ((command.length > 0 || wakeResult.matched) && (conversationPhase === 'grace_wait' || conversationPhase === 'awaiting_help_reply')) {
          clearTimeout(graceTimeout);
          clearTimeout(noReplyTimeout);
          clearTimeout(manualVoiceTimeout);
          conversationPhase = conversationPhase === 'grace_wait' ? 'grace_listening' : 'listening_help_reply';
          manualVoiceTimeout = setTimeout(resetVoiceSession, 10000);
        }
        showOverlay(command || 'Listening... speak your command', 'listening', command.length > 0);

        clearTimeout(speechTimeout);
        if (isFinal) {
          if (command.length > 0) {
            submitVoiceCommand(command);
          } else if (conversationPhase !== 'listening_help_reply' && conversationPhase !== 'listening_command') {
            // User said only "Hey Sage" — keep listening window active for next utterance
            activateListeningMode();
          }
        } else if (command.length > 0) {
          // Wait slightly longer for 1-word prefixes so multi-word commands aren't cut off mid-breath
          const pauseMs = command.split(/\s+/).length <= 1 ? 1100 : 850;
          speechTimeout = setTimeout(() => submitVoiceCommand(command), pauseMs);
        }
      }
    };

    let lastRecError = '';
    recognition.onerror = (event) => {
      clearTimeout(recognitionStartGuard);
      isRecognitionStarting = false;
      lastRecError = event.error || '';
      if (event.error !== 'aborted' && event.error !== 'no-speech') {
        console.error('Speech recognition error:', event.error);
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'audio-capture') {
        isListening = false;
        clearTimeout(restartTimeout);
        resetVoiceSession();
        // Only lock out retries if THIS failing start() ran with a real user gesture (never pre-gesture boot)
        if (lastStartHadGesture || event.error === 'audio-capture') {
          window.hasMicPermissionError = true;
          detachGestureListeners?.();
        }
      }
    };

    recognition.onend = () => {
      clearTimeout(recognitionStartGuard);
      isListening = false;
      isRecognitionStarting = false;
      if (botIcon) botIcon.style.boxShadow = '';
      if (micBtn && !manualVoice && !wakeWordTriggered) {
        micBtn.style.color = 'var(--text-muted)';
      }

      if (isSpeaking || isSubmitting || isAudioRecording || conversationPhase === 'speaking' || conversationPhase === 'asking_help' || conversationPhase === 'farewell') {
        return;
      }

      if (!micStartedOnce && !hasUserGesture && !manualVoice && !wakeWordTriggered) {
        return;
      }

      if (manualVoice || wakeWordTriggered || isVoiceSession) {
        // Re-open mic right away to capture follow-up without repeating wake word
        scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
      } else {
        scheduleRecognitionRestart(lastRecError === 'network' ? 1500 : 300);
      }
      lastRecError = '';
    };
  }

  if (SpeechRecognitionCtor) {
    window.hasMicPermissionError = false;
    initSpeechEngine();

    if (micBtn) {
      micBtn.onclick = () => {
        hasUserGesture = true;
        window.hasMicPermissionError = false;
        unlockAudio();
        stopSpeechPlayback();
        isSpeaking = false;
        if (botIcon) botIcon.classList.remove('ai-speaking');
        activateListeningMode();
        playBeep();
        showToast('Listening... speak your command!', 'success');
        if (!shouldUseAudioCapture() && !isListening) {
          safeStartRecognition(true);
        }
      };
    }

    const gestureEvents = ['click', 'keydown', 'touchend'];
    const startOnInteraction = () => {
      hasUserGesture = true;
      unlockAudio();
      if (!wakeWordEnabled || isListening || isRecognitionStarting || isSpeaking || isSubmitting || isAudioRecording) return;
      safeStartRecognition(true);
    };

    detachGestureListeners = () => {
      gestureEvents.forEach((evt) => document.removeEventListener(evt, startOnInteraction, { capture: true }));
    };

    if (wakeWordEnabled) {
      gestureEvents.forEach((evt) => document.addEventListener(evt, startOnInteraction, { capture: true, passive: true }));

      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        navigator.permissions.query({ name: 'microphone' })
          .then((status) => {
            if (wakeWordEnabled && (status.state === 'granted' || hasUserGesture)) {
              safeStartRecognition(hasUserGesture);
            }
          })
          .catch(() => {
            safeStartRecognition(hasUserGesture);
          });
      } else {
        safeStartRecognition(hasUserGesture);
      }
    }

    // Watchdog pacemaker: keeps background wake-word mic alive if recognition drops silently
    setInterval(() => {
      if (wakeWordEnabled && (micStartedOnce || hasUserGesture) && !isListening && !isRecognitionStarting && !isSpeaking && !isSubmitting && !isAudioRecording && !window.hasMicPermissionError) {
        scheduleRecognitionRestart(100);
      }
    }, 2500);
  } else {
    console.warn('Speech recognition not supported in this browser.');
    if (micBtn) micBtn.style.display = 'none';
    if (wakeToggleBtn) wakeToggleBtn.style.display = 'none';
  }

  // Text command handling
  const handleTextSubmit = () => {
    hasUserGesture = true;
    unlockAudio();
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = '';
    addWelcomeMessageIfEmpty();
    processCommand(text, false);
  };

  if (sendBtn) sendBtn.onclick = handleTextSubmit;
  if (chatInput) {
    chatInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') handleTextSubmit();
    });
  }

  async function processCommand(commandText, fromVoice, audioOptions = null) {
    const myCommandToken = ++activeCommandToken;
    isSubmitting = true;
    isVoiceSession = Boolean(fromVoice);

    const hasAudioPayload = Boolean(audioOptions && audioOptions.audioBase64);
    let userMsgEl = null;
    if (!hasAudioPayload) {
      appendChatMessage('user', commandText);
    }

    const loadingId = 'loading-' + Date.now();
    appendChatMessage('assistant', '<i class="fa-solid fa-spinner fa-spin"></i> Processing...', loadingId, true);

    try {
      const requestHistory = [...chatHistory];
      if (audioOptions?.fromHelpReply) {
        requestHistory.push({
          role: 'assistant',
          content: getLocalizedPhrase(LOCALIZED_HELP_PROMPTS, sessionLanguage)
        });
      }

      const wantVoice = false;
      const preferredVoice = localStorage.getItem('ai_preferred_voice') || 'en-US-EmmaMultilingualNeural';
      const res = hasAudioPayload
        ? await api.sendAiCommand('', requestHistory, {
            audioBase64: audioOptions.audioBase64,
            audioMimeType: audioOptions.audioMimeType,
            wantVoice,
            voice: preferredVoice
          })
        : await api.sendAiCommand(commandText, requestHistory, {
            wantVoice,
            voice: preferredVoice
          });

      document.getElementById(loadingId)?.remove();
      if (botIcon) botIcon.classList.remove('ai-processing');
      if (myCommandToken !== activeCommandToken) {
        return;
      }

      if (res.success && res.data) {
        if (res.data.emptyAudio) {
          if (audioOptions?.fromHelpReply) {
            resetVoiceSession();
            scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
          } else if (audioOptions?.fromGraceWait) {
            conversationPhase = 'grace_wait';
            const helpPrompt = getLocalizedPhrase(LOCALIZED_HELP_PROMPTS, sessionLanguage);
            conversationPhase = 'asking_help';
            if (voiceMuted) {
              showOverlay(helpPrompt, 'listening');
              startHelpReplyWindow();
            } else {
              isSpeaking = true;
              speakContent(helpPrompt, { mode: 'help_prompt', followUp: false, isVoice: true, language: sessionLanguage });
            }
          } else {
            resetVoiceSession();
            scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
          }
          return;
        }

        let effectiveCommand = String(res.data.transcript || commandText || '').trim();
        if (hasAudioPayload && effectiveCommand) {
          const wakeStrip = detectWakeWord(effectiveCommand);
          if (wakeStrip.matched && wakeStrip.command) {
            effectiveCommand = wakeStrip.command;
          }
          userMsgEl = appendChatMessage('user', effectiveCommand);
        }

        if (res.data.language) {
          const langCode = String(res.data.language).toLowerCase().split('-')[0];
          sessionLanguage = (langCode && langCode !== 'und' && langCode !== 'unknown') ? langCode : 'en';
        }

        const { action, payload, actions, message, endSession, ttsAudioBase64, ttsMimeType } = res.data;
        const aiMessage = message || (payload && payload.message);
        const actionList = Array.isArray(actions) && actions.length > 0
          ? actions
          : [{ action, payload }];
        const hasEditFitness = actionList.some(item => item.action === 'EDIT_FITNESS');
        const primaryAction = actionList[0]?.action || action;
        const isFarewell = Boolean(endSession)
          || isFarewellCommand(effectiveCommand)
          || (audioOptions?.fromHelpReply && isDeclineReply(effectiveCommand))
          || (primaryAction === 'CHAT' && looksLikeFarewellReply(aiMessage));

        if (effectiveCommand) {
          chatHistory.push({ role: 'user', content: effectiveCommand });
        }
        if (aiMessage) chatHistory.push({ role: 'assistant', content: aiMessage });
        if (chatHistory.length > 12) chatHistory = chatHistory.slice(-12);

        if (audioOptions?.fromHelpReply && primaryAction === 'CHAT' && isDeclineReply(effectiveCommand)) {
          resetVoiceSession();
          scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
          return;
        }

        if (fromVoice && !isFarewell && !hasEditFitness) {
          prefetchTts(getLocalizedPhrase(LOCALIZED_HELP_PROMPTS, sessionLanguage), sessionLanguage);
        }

        if (aiMessage) {
          appendChatMessage('assistant', aiMessage);
          if (fromVoice || !voiceMuted) {
            speakContent(aiMessage, {
              mode: isFarewell ? 'farewell' : 'response',
              followUp: !hasEditFitness && !isFarewell,
              isVoice: Boolean(fromVoice),
              language: sessionLanguage,
              audioBase64: ttsAudioBase64 || null,
              audioMimeType: ttsMimeType || 'audio/mpeg'
            });
          } else {
            if (isFarewell) {
              resetVoiceSession();
            } else if (fromVoice) {
              startGraceWait();
            } else {
              hideOverlay();
            }
          }
        } else if (!hasEditFitness) {
          if (isFarewell) resetVoiceSession();
          else if (fromVoice) startGraceWait();
          else resetVoiceSession();
        }

        for (const item of actionList) {
          if (myCommandToken !== activeCommandToken) break;
          await executeAction(item.action, item.payload || {}, Boolean(fromVoice));
        }
      } else {
        appendChatMessage('assistant', 'Sorry, I encountered an error.');
        resetVoiceSession();
      }
    } catch (e) {
      document.getElementById(loadingId)?.remove();
      if (userMsgEl) userMsgEl.remove?.();
      if (botIcon) botIcon.classList.remove('ai-processing');
      appendChatMessage('assistant', 'Error: ' + e.message);
      resetVoiceSession();
    } finally {
      isSubmitting = false;
      if (!isSpeaking && !isAudioRecording) {
        scheduleRecognitionRestart(conversationPhase === 'idle' ? 350 : MIC_RESTART_DELAY_MS);
      }
    }
  }

  async function executeAction(action, payload, fromVoice = false) {
    if (action === 'NAVIGATE' && payload.tab) {
      await window.navigateToModule?.(payload.tab);
    } else if (action === 'SET_THEME' && payload.theme) {
      const current = document.documentElement.getAttribute('data-theme');
      if (current !== payload.theme) {
        document.getElementById('theme-toggle-btn')?.click();
      }
      showToast(`Switched to ${payload.theme} mode`);
    } else if (action === 'ADD_HABIT' || action === 'CHECKIN_HABIT') {
      await window.navigateToModule?.('habits');
      window.dispatchEvent(new CustomEvent('ai_refresh_habits'));
      window.dispatchEvent(new CustomEvent('ai_refresh_dashboard'));
      showToast(action === 'CHECKIN_HABIT' ? 'Habit checked in!' : 'Habit added!', 'success');
    } else if (action === 'ADD_TASK' || action === 'COMPLETE_TASK') {
      await window.navigateToModule?.('tasks');
      window.dispatchEvent(new CustomEvent('ai_refresh_tasks'));
      window.dispatchEvent(new CustomEvent('ai_refresh_dashboard'));
      showToast(action === 'COMPLETE_TASK' ? 'Task completed!' : 'Task added!', 'success');
    } else if (action === 'ADD_GOAL' || action === 'UPDATE_GOAL') {
      await window.navigateToModule?.('goals');
      window.dispatchEvent(new CustomEvent('ai_refresh_goals'));
      window.dispatchEvent(new CustomEvent('ai_refresh_dashboard'));
      showToast(action === 'UPDATE_GOAL' ? 'Goal updated!' : 'Goal added!', 'success');
    } else if (action === 'ADD_EXPENSE') {
      await window.navigateToModule?.('expenses');
      window.dispatchEvent(new CustomEvent('ai_refresh_expenses'));
      window.dispatchEvent(new CustomEvent('ai_refresh_dashboard'));
      showToast('Transaction logged!', 'success');
    } else if (action === 'ADD_NOTE') {
      await window.navigateToModule?.('notes');
      window.dispatchEvent(new CustomEvent('ai_refresh_notes'));
      showToast('Note saved!', 'success');
    } else if (action === 'CREATE_AUTOMATION' || action === 'LIST_AUTOMATIONS') {
      await window.navigateToModule?.('fitness');
      window.dispatchEvent(new CustomEvent('ai_refresh_automations'));
      if (action === 'CREATE_AUTOMATION') showToast('Automation created!', 'success');
    } else if (action === 'START_POMODORO') {
      await window.navigateToModule?.('pomodoro');
      window.dispatchEvent(new CustomEvent('ai_start_pomodoro', { detail: { minutes: payload.minutes || null } }));
    } else if (action === 'PAUSE_POMODORO') {
      window.dispatchEvent(new CustomEvent('ai_pause_pomodoro'));
    } else if (action === 'RESET_POMODORO') {
      window.dispatchEvent(new CustomEvent('ai_reset_pomodoro'));
    } else if (action === 'EDIT_FITNESS') {
      await window.navigateToModule?.('fitness');

      const loadingId = 'loading-' + Date.now();
      appendChatMessage('assistant', '<i class="fa-solid fa-spinner fa-spin"></i> Consulting Sage...', loadingId, true);
      showOverlay('Consulting Sage...', 'speaking');

      api.editFitnessPlan(payload.prompt || 'Change my plan').then(res => {
        document.getElementById(loadingId)?.remove();
        if (res.success && res.data && res.data.chatHistory) {
          const history = res.data.chatHistory;
          const lastMsg = history[history.length - 1].content;
          appendChatMessage('assistant', lastMsg);
          showOverlay(lastMsg, 'speaking');
          speakContent(lastMsg, { mode: 'response', followUp: true, isVoice: fromVoice });
          window.dispatchEvent(new CustomEvent('ai_refresh_fitness'));
        } else {
          appendChatMessage('assistant', 'Sorry, I had trouble updating your fitness plan.');
          resetVoiceSession();
        }
      }).catch(() => {
        document.getElementById(loadingId)?.remove();
        appendChatMessage('assistant', 'Network error reaching Sage.');
        resetVoiceSession();
      });
    }
  }

  function appendChatMessage(role, content, id = null, isRawHtml = false) {
    if (!messagesDiv) return;
    const msgEl = document.createElement('div');
    if (id) msgEl.id = id;
    msgEl.className = `chat-msg ${role}`;
    if (isRawHtml) {
      msgEl.innerHTML = content;
    } else {
      msgEl.textContent = content;
    }
    messagesDiv.appendChild(msgEl);
    scrollToBottom();
    return msgEl;
  }

  function scrollToBottom() {
    if (messagesDiv) messagesDiv.scrollTop = messagesDiv.scrollHeight;
  }

  function speakContent(text, {
    mode = 'response',
    followUp = true,
    isVoice = isVoiceSession,
    language = sessionLanguage,
    audioBase64 = null,
    audioMimeType = 'audio/mpeg',
    onStart = null
  } = {}) {
    const cleanText = String(text || '').replace(/<[^>]*>?/gm, '').trim();
    if (!cleanText) return;

    let startedDisplay = false;
    const triggerStartDisplay = (durationSec = 0) => {
      if (startedDisplay) return;
      startedDisplay = true;
      showOverlay(cleanText, 'speaking', false, durationSec);
      onStart?.();
    };

    let finished = false;
    const finishSpeaking = () => {
      if (finished) return;
      finished = true;
      clearTimeout(speechSafetyTimeout);
      clearInterval(typewriterInterval);
      isSpeaking = false;
      if (botIcon) botIcon.classList.remove('ai-speaking');
      triggerStartDisplay(0);
      if (siriText) {
        siriText.textContent = cleanText;
        siriText.scrollTop = siriText.scrollHeight;
      }

      if (mode === 'farewell') {
        resetVoiceSession();
        scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
        return;
      }

      if (mode === 'help_prompt') {
        startHelpReplyWindow();
        return;
      }

      if (!followUp) {
        return;
      }

      if (!isVoice) {
        clearConversationTimers();
        overlayHideTimeout = setTimeout(() => {
          if (!isSpeaking && !isSubmitting && !manualVoice) {
            hideOverlay();
          }
        }, GRACE_WAIT_MS);
        scheduleRecognitionRestart(250);
        return;
      }

      if (cleanText.endsWith('?') || cleanText.endsWith('？')) {
        activateListeningMode(9000, null);
        scheduleRecognitionRestart(MIC_RESTART_DELAY_MS);
        return;
      }

      startGraceWait();
    };

    if (voiceMuted) {
      onStart?.();
      if (mode === 'farewell') {
        overlayHideTimeout = setTimeout(resetVoiceSession, 1200);
      } else if (isVoice && followUp && mode !== 'help_prompt') {
        startGraceWait();
      } else if (mode === 'help_prompt') {
        startHelpReplyWindow();
      } else {
        overlayHideTimeout = setTimeout(hideOverlay, GRACE_WAIT_MS);
      }
      return;
    }

    stopSpeechPlayback();
    const speechToken = activeSpeechToken;
    conversationPhase = mode === 'help_prompt' ? 'asking_help' : (mode === 'farewell' ? 'farewell' : 'speaking');
    isSpeaking = true;
    // Display the response right away so the UI feels instantaneous while voice streams
    triggerStartDisplay(0);

    const speakWithBrowserFallback = () => {
      if (speechToken !== activeSpeechToken || finished) return;
      if (!('speechSynthesis' in window)) {
        finishSpeaking();
        return;
      }

      currentUtterance = new SpeechSynthesisUtterance(cleanText);
      const langCode = String(language || 'en').toLowerCase().split('-')[0];
      currentUtterance.lang = langCode === 'en' ? 'en-US' : langCode;

      let utteranceStarted = false;
      const startWatchdog = setTimeout(() => {
        if (!utteranceStarted && speechToken === activeSpeechToken && !finished) {
          finishSpeaking();
        }
      }, 1500);

      currentUtterance.onstart = () => {
        utteranceStarted = true;
        clearTimeout(startWatchdog);
        isSpeaking = true;
        if (botIcon) botIcon.classList.add('ai-speaking');
        triggerStartDisplay(0);
      };
      currentUtterance.onend = () => {
        clearTimeout(startWatchdog);
        finishSpeaking();
      };
      currentUtterance.onerror = () => {
        clearTimeout(startWatchdog);
        finishSpeaking();
      };

      clearTimeout(speechSafetyTimeout);
      speechSafetyTimeout = setTimeout(finishSpeaking, Math.max(8000, cleanText.length * 90 + 3000));

      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) {
        const savedVoiceName = localStorage.getItem('ai_preferred_voice');
        let selected = langCode === 'en' && savedVoiceName
          ? voices.find(v => v.name === savedVoiceName)
          : null;
        if (!selected) {
          selected = voices.find(v => v.lang.toLowerCase().startsWith(langCode) && (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('Microsoft')));
        }
        if (!selected) {
          selected = voices.find(v => v.lang.toLowerCase().startsWith(langCode));
        }
        if (selected) currentUtterance.voice = selected;
      }

      try { window.speechSynthesis.resume(); } catch (_) {}
      window.speechSynthesis.speak(currentUtterance);
    };

    const playBlobOnSageAudio = async (blob) => {
      if (speechToken !== activeSpeechToken || finished) return;
      currentAudioUrl = URL.createObjectURL(blob);
      sageAudio.src = currentAudioUrl;
      sageAudio.onplaying = () => {
        if (speechToken !== activeSpeechToken || finished) return;
        const dur = Number.isFinite(sageAudio.duration) ? sageAudio.duration : 0;
        triggerStartDisplay(dur);
      };
      sageAudio.onended = () => {
        if (currentAudioUrl) {
          try { URL.revokeObjectURL(currentAudioUrl); } catch (_) {}
          currentAudioUrl = null;
        }
        finishSpeaking();
      };
      sageAudio.onerror = () => {
        speakWithBrowserFallback();
      };
      if (botIcon) botIcon.classList.add('ai-speaking');
      await sageAudio.play();
    };

    const preferredVoice = localStorage.getItem('ai_preferred_voice') || 'en-US-EmmaMultilingualNeural';
    if (sageAudio) {
      clearTimeout(speechSafetyTimeout);
      speechSafetyTimeout = setTimeout(finishSpeaking, Math.max(12000, cleanText.length * 110 + 4500));

      if (audioBase64) {
        try {
          const inlineBlob = base64ToBlob(audioBase64, audioMimeType || 'audio/mpeg');
          playBlobOnSageAudio(inlineBlob).catch(() => speakWithBrowserFallback());
          return;
        } catch (_) {}
      }

      const cacheKey = `${language || 'en'}|${preferredVoice}|${cleanText}`;
      if (ttsBlobCache.has(cacheKey)) {
        playBlobOnSageAudio(ttsBlobCache.get(cacheKey)).catch(() => speakWithBrowserFallback());
        return;
      }

      if (typeof api.synthesizeSpeech === 'function') {
        Promise.race([
          api.synthesizeSpeech(cleanText, language, preferredVoice),
          new Promise((_, reject) => setTimeout(() => reject(new Error('TTS client timeout')), 1600))
        ])
          .then((blob) => playBlobOnSageAudio(blob))
          .catch(() => speakWithBrowserFallback());
        return;
      }
    }

    speakWithBrowserFallback();
  }
}

// --- Voice Selection Settings ---
function initVoiceSettings() {
  const select = document.getElementById('ai-voice-select');
  const testBtn = document.getElementById('btn-test-voice');
  if (!select || !testBtn) return;

  const fallbackVoices = [
    { id: 'en-US-EmmaMultilingualNeural', label: 'Emma — Natural Multilingual (Female)' },
    { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew — Natural Multilingual (Male)' },
    { id: 'en-US-AvaMultilingualNeural', label: 'Ava — Expressive Multilingual (Female)' },
    { id: 'en-US-BrianMultilingualNeural', label: 'Brian — Warm Multilingual (Male)' },
    { id: 'en-IN-NeerjaNeural', label: 'Neerja — Indian English (Female)' },
    { id: 'en-IN-PrabhatNeural', label: 'Prabhat — Indian English (Male)' }
  ];

  function renderVoiceOptions(voiceList) {
    select.innerHTML = '';
    const seen = new Set();
    voiceList.forEach((v) => {
      if (!seen.has(v.id)) {
        seen.add(v.id);
        const option = document.createElement('option');
        option.value = v.id;
        option.textContent = v.label;
        select.appendChild(option);
      }
    });
    const savedVoice = localStorage.getItem('ai_preferred_voice') || 'en-US-EmmaMultilingualNeural';
    if (seen.has(savedVoice)) {
      select.value = savedVoice;
    }
  }

  renderVoiceOptions(fallbackVoices);
  if (api.token && typeof api.getAiVoices === 'function') {
    api.getAiVoices()
      .then((res) => {
        if (res?.success && Array.isArray(res.data?.voices) && res.data.voices.length > 0) {
          renderVoiceOptions(res.data.voices);
        }
      })
      .catch(() => {});
  }

  select.onchange = () => {
    localStorage.setItem('ai_preferred_voice', select.value);
  };

  testBtn.onclick = async () => {
    const sampleText = 'Hello, I am Sage. Speak to me in any language and I will reply naturally.';
    try {
      if (typeof api.synthesizeSpeech === 'function') {
        const blob = await api.synthesizeSpeech(sampleText, 'en', select.value);
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play();
        return;
      }
    } catch (_) {}

    if ('speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(sampleText);
      window.speechSynthesis.speak(utterance);
    }
  };
}

document.addEventListener('DOMContentLoaded', initVoiceSettings);

import { api } from './api.js';
import { showToast } from './components/ui.js';
import { detectWakeWord, isCancelCommand } from './wakeword.js';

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
  let manualVoice = false;
  let isSpeaking = false;
  let isSubmitting = false;
  let wakeWordTriggered = false;
  let recognition = null;
  let manualVoiceTimeout = null;
  let speechTimeout = null;
  let speechSafetyTimeout = null;
  let currentUtterance = null;
  let restartTimeout = null;
  let typewriterInterval = null;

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

  function showOverlay(text, state = 'listening', hasSpeech = false) {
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
        let i = 0;
        typewriterInterval = setInterval(() => {
          if (i < words.length) {
            siriText.textContent += (i > 0 ? ' ' : '') + words[i];
            siriText.scrollTop = siriText.scrollHeight;
            i++;
          } else {
            clearInterval(typewriterInterval);
          }
        }, 200);
      } else {
        siriText.textContent = text;
      }
    }
  }

  function hideOverlay() {
    if (siriOverlay) siriOverlay.className = '';
    clearInterval(typewriterInterval);
  }

  function resetVoiceSession() {
    wakeWordTriggered = false;
    manualVoice = false;
    clearTimeout(manualVoiceTimeout);
    clearTimeout(speechTimeout);
    if (!isListening && micBtn) micBtn.style.color = 'var(--text-muted)';
    hideOverlay();
  }

  function activateListeningMode(durationMs = 9000) {
    manualVoice = true;
    if (micBtn) micBtn.style.color = 'var(--success-color)';
    showOverlay('Listening... speak your command', 'listening');
    clearTimeout(manualVoiceTimeout);
    manualVoiceTimeout = setTimeout(() => {
      resetVoiceSession();
    }, durationMs);
  }

  function scheduleRecognitionRestart(delayMs = 450) {
    if (!SpeechRecognitionCtor || !wakeWordEnabled || isSpeaking || isSubmitting || window.hasMicPermissionError) {
      return;
    }
    clearTimeout(restartTimeout);
    restartTimeout = setTimeout(() => {
      if (isListening || isSpeaking || isSubmitting || !wakeWordEnabled || window.hasMicPermissionError) return;
      try {
        recognition.start();
      } catch (_) {
        initSpeechEngine();
        try { recognition.start(); } catch (_) {}
      }
    }, delayMs);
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
    closeChat.onclick = () => { chatPanel.style.display = 'none'; };
  }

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
      if (voiceMuted && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        isSpeaking = false;
        hideOverlay();
      }
      syncHeaderButtons();
      showToast(voiceMuted ? 'Sage voice muted' : 'Sage voice unmuted');
    };
  }

  if (wakeToggleBtn) {
    wakeToggleBtn.onclick = () => {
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

  function submitVoiceCommand(cmd) {
    const cleaned = String(cmd || '').trim();
    clearTimeout(speechTimeout);
    clearTimeout(manualVoiceTimeout);

    if (!cleaned) {
      activateListeningMode();
      return;
    }

    if (isCancelCommand(cleaned)) {
      resetVoiceSession();
      showToast('Sage listening cancelled');
      return;
    }

    wakeWordTriggered = false;
    manualVoice = false;
    isSubmitting = true;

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
      isListening = true;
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

      const wakeResult = detectWakeWord(transcript);

      if (wakeResult.matched && (wakeWordEnabled || manualVoice)) {
        if (!wakeWordTriggered) {
          wakeWordTriggered = true;
          playBeep();
        }
        activateListeningMode();
      }

      if (manualVoice || wakeWordTriggered) {
        const command = wakeResult.matched ? wakeResult.command : transcript;
        showOverlay(command || 'Listening... speak your command', 'listening', command.length > 0);

        clearTimeout(speechTimeout);
        if (isFinal) {
          if (command.length > 0) {
            submitVoiceCommand(command);
          } else {
            // User said only "Hey Sage" — keep listening window active for next utterance
            activateListeningMode();
          }
        } else if (command.length > 0) {
          // Auto-submit after 1.3s of silence for browsers where isFinal lags
          speechTimeout = setTimeout(() => submitVoiceCommand(command), 1300);
        }
      }
    };

    recognition.onerror = (event) => {
      if (event.error !== 'aborted' && event.error !== 'no-speech') {
        console.error('Speech recognition error:', event.error);
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'audio-capture') {
        isListening = false;
        window.hasMicPermissionError = true;
        clearTimeout(restartTimeout);
        resetVoiceSession();
      }
    };

    recognition.onend = () => {
      isListening = false;
      if (botIcon) botIcon.style.boxShadow = '';
      if (micBtn && !manualVoice && !wakeWordTriggered) {
        micBtn.style.color = 'var(--text-muted)';
      }

      if (manualVoice || wakeWordTriggered) {
        // Re-open mic right away to capture follow-up after wake word
        clearTimeout(restartTimeout);
        restartTimeout = setTimeout(() => {
          if (!isListening && !isSpeaking && !isSubmitting && !window.hasMicPermissionError) {
            try { recognition.start(); } catch (_) {
              initSpeechEngine();
              try { recognition.start(); } catch (_) {}
            }
          }
        }, 180);
      } else {
        scheduleRecognitionRestart(450);
      }
    };
  }

  if (SpeechRecognitionCtor) {
    window.hasMicPermissionError = false;
    initSpeechEngine();

    if (micBtn) {
      micBtn.onclick = () => {
        window.hasMicPermissionError = false;
        activateListeningMode();
        playBeep();
        showToast('Listening... speak your command!', 'success');
        if (!isListening) {
          try {
            recognition.start();
          } catch (_) {
            initSpeechEngine();
            try { recognition.start(); } catch (_) {}
          }
        }
      };
    }

    if (wakeWordEnabled) {
      try {
        recognition.start();
      } catch (_) {}

      const startOnInteraction = () => {
        if (wakeWordEnabled && !isListening && !isSpeaking && !window.hasMicPermissionError) {
          try { recognition.start(); } catch (_) {}
        }
        document.removeEventListener('click', startOnInteraction);
        document.removeEventListener('keydown', startOnInteraction);
        document.removeEventListener('touchstart', startOnInteraction);
      };

      document.addEventListener('click', startOnInteraction);
      document.addEventListener('keydown', startOnInteraction);
      document.addEventListener('touchstart', startOnInteraction, { passive: true });
    }

    // Watchdog pacemaker
    setInterval(() => {
      if (wakeWordEnabled && !isListening && !isSpeaking && !isSubmitting && !window.hasMicPermissionError) {
        scheduleRecognitionRestart(100);
      }
    }, 5000);
  } else {
    console.warn('Speech recognition not supported in this browser.');
    if (micBtn) micBtn.style.display = 'none';
    if (wakeToggleBtn) wakeToggleBtn.style.display = 'none';
  }

  // Text command handling
  const handleTextSubmit = () => {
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

  async function processCommand(commandText, fromVoice) {
    isSubmitting = true;
    appendChatMessage('user', commandText);

    const loadingId = 'loading-' + Date.now();
    appendChatMessage('assistant', '<i class="fa-solid fa-spinner fa-spin"></i> Processing...', loadingId, true);

    try {
      const res = await api.sendAiCommand(commandText, chatHistory);
      document.getElementById(loadingId)?.remove();
      if (botIcon) botIcon.classList.remove('ai-processing');

      if (res.success && res.data) {
        const { action, payload, actions, message } = res.data;
        const aiMessage = message || (payload && payload.message);

        chatHistory.push({ role: 'user', content: commandText });
        if (aiMessage) chatHistory.push({ role: 'assistant', content: aiMessage });
        if (chatHistory.length > 12) chatHistory = chatHistory.slice(-12);

        if (aiMessage) {
          appendChatMessage('assistant', aiMessage);
          if (fromVoice || !voiceMuted) {
            showOverlay(aiMessage, 'speaking');
            speakContent(aiMessage);
          } else {
            hideOverlay();
          }
        } else {
          hideOverlay();
        }

        const actionList = Array.isArray(actions) && actions.length > 0
          ? actions
          : [{ action, payload }];

        for (const item of actionList) {
          await executeAction(item.action, item.payload || {});
        }
      } else {
        appendChatMessage('assistant', 'Sorry, I encountered an error.');
        hideOverlay();
      }
    } catch (e) {
      document.getElementById(loadingId)?.remove();
      if (botIcon) botIcon.classList.remove('ai-processing');
      appendChatMessage('assistant', 'Error: ' + e.message);
      hideOverlay();
    } finally {
      isSubmitting = false;
      if (!isSpeaking) {
        scheduleRecognitionRestart(500);
      }
    }
  }

  async function executeAction(action, payload) {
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
          speakContent(lastMsg);
          showOverlay(lastMsg, 'speaking');
          window.dispatchEvent(new CustomEvent('ai_refresh_fitness'));
        } else {
          appendChatMessage('assistant', 'Sorry, I had trouble updating your fitness plan.');
          hideOverlay();
        }
      }).catch(() => {
        document.getElementById(loadingId)?.remove();
        appendChatMessage('assistant', 'Network error reaching Sage.');
        hideOverlay();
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
  }

  function scrollToBottom() {
    if (messagesDiv) messagesDiv.scrollTop = messagesDiv.scrollHeight;
  }

  function speakContent(text) {
    if (voiceMuted || !('speechSynthesis' in window)) {
      setTimeout(hideOverlay, 1500);
      return;
    }

    window.speechSynthesis.cancel();
    const cleanText = String(text || '').replace(/<[^>]*>?/gm, '');
    if (!cleanText) return;

    currentUtterance = new SpeechSynthesisUtterance(cleanText);
    currentUtterance.lang = 'en-US';

    let finished = false;
    const finishSpeaking = () => {
      if (finished) return;
      finished = true;
      clearTimeout(speechSafetyTimeout);
      isSpeaking = false;
      if (botIcon) botIcon.classList.remove('ai-speaking');
      hideOverlay();

      if (cleanText.trim().endsWith('?')) {
        activateListeningMode();
      }
      scheduleRecognitionRestart(450);
    };

    currentUtterance.onstart = () => {
      isSpeaking = true;
      if (botIcon) botIcon.classList.add('ai-speaking');
    };
    currentUtterance.onend = finishSpeaking;
    currentUtterance.onerror = finishSpeaking;

    clearTimeout(speechSafetyTimeout);
    speechSafetyTimeout = setTimeout(finishSpeaking, 8000);

    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
      const savedVoiceName = localStorage.getItem('ai_preferred_voice');
      let selected = savedVoiceName ? voices.find(v => v.name === savedVoiceName) : null;
      if (!selected) {
        selected = voices.find(v => v.lang.includes('en') && (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('Samantha')));
      }
      if (selected) currentUtterance.voice = selected;
    }

    window.speechSynthesis.speak(currentUtterance);
  }
}

// --- Voice Selection Settings ---
function initVoiceSettings() {
  const select = document.getElementById('ai-voice-select');
  const testBtn = document.getElementById('btn-test-voice');
  if (!select || !testBtn || !('speechSynthesis' in window)) return;

  function populateVoices() {
    let voices = window.speechSynthesis.getVoices().filter(v => v.lang.startsWith('en'));
    const allowed = ['google', 'microsoft', 'siri', 'samantha', 'alex', 'daniel', 'karen', 'moira', 'rishi', 'tessa'];
    voices = voices.filter(v => v.default || allowed.some(p => v.name.toLowerCase().includes(p)));

    if (voices.length === 0) return;

    select.innerHTML = '';
    const seen = new Set();
    voices.forEach((v) => {
      if (!seen.has(v.name)) {
        seen.add(v.name);
        const option = document.createElement('option');
        option.value = v.name;
        option.textContent = `${v.name} (${v.lang})`;
        select.appendChild(option);
      }
    });

    const savedVoice = localStorage.getItem('ai_preferred_voice');
    if (savedVoice && seen.has(savedVoice)) {
      select.value = savedVoice;
    }
  }

  populateVoices();
  if (window.speechSynthesis.onvoiceschanged !== undefined) {
    window.speechSynthesis.onvoiceschanged = populateVoices;
  }

  select.onchange = () => {
    localStorage.setItem('ai_preferred_voice', select.value);
  };

  testBtn.onclick = () => {
    const utterance = new SpeechSynthesisUtterance('Hello, I am Sage. How can I assist you today?');
    const voices = window.speechSynthesis.getVoices();
    const selectedVoice = voices.find(v => v.name === select.value);
    if (selectedVoice) {
      utterance.voice = selectedVoice;
    }
    window.speechSynthesis.speak(utterance);
  };
}

document.addEventListener('DOMContentLoaded', initVoiceSettings);

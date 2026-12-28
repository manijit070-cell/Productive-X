import { customAlert, showToast } from '../components/ui.js';
import { triggerAutomationEvent } from './automations.js';
import { triggerHaptic } from '../capacitor-bridge.js';

let timerInterval;
let workMinutes = 25;
let breakMinutes = 5;
let activeSessionMinutes = 25;
let timeLeft = 0;
let endTimeMs = null;
let isRunning = false;
let mode = 'work'; // work or break
let history = []; // { timestamp, duration }
let ambientCtx = null;
let ambientStopFn = null;
let activeSound = 'off';

function stopAmbientSound() {
  if (ambientStopFn) {
    try { ambientStopFn(); } catch (_) {}
    ambientStopFn = null;
  }
  if (ambientCtx) {
    try { ambientCtx.close(); } catch (_) {}
    ambientCtx = null;
  }
}

function startAmbientSound(type) {
  stopAmbientSound();
  activeSound = type;
  if (type === 'off') return;

  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ambientCtx = new AudioCtx();
    const ctx = ambientCtx;
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.08;
    masterGain.connect(ctx.destination);

    if (type === 'alpha') {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.value = 210;
      osc2.frequency.value = 220; // 10Hz alpha binaural gentle hum
      osc1.connect(masterGain);
      osc2.connect(masterGain);
      osc1.start();
      osc2.start();
      ambientStopFn = () => {
        osc1.stop();
        osc2.stop();
      };
    } else {
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0.0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        if (type === 'brown') {
          output[i] = (lastOut + (0.02 * white)) / 1.02;
          lastOut = output[i];
          output[i] *= 3.2;
        } else {
          // Soft filtered rain noise
          output[i] = (lastOut + (0.08 * white)) / 1.08;
          lastOut = output[i];
          output[i] *= 1.6;
        }
      }
      const whiteNoise = ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;
      whiteNoise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = type === 'rain' ? 1400 : 420;

      whiteNoise.connect(filter);
      filter.connect(masterGain);
      whiteNoise.start(0);
      ambientStopFn = () => whiteNoise.stop();
    }
  } catch (_) {}
}

export function initPomodoro() {
  loadSettings();
  loadHistory();
  activeSessionMinutes = workMinutes;

  document.getElementById('pomodoro-start').onclick = toggleTimer;
  document.getElementById('pomodoro-reset').onclick = resetTimer;
  document.getElementById('pomodoro-mode').onclick = () => toggleMode(false);

  document.querySelectorAll('.pomo-preset-btn').forEach(btn => {
    btn.onclick = () => {
      triggerHaptic('selection');
      const mins = parseInt(btn.getAttribute('data-mins'), 10);
      if (!mins) return;
      workMinutes = mins;
      activeSessionMinutes = mins;
      mode = 'work';
      clearInterval(timerInterval);
      isRunning = false;
      endTimeMs = null;
      timeLeft = mins * 60;
      document.getElementById('pomodoro-start').innerHTML = '<i class="fa-solid fa-play"></i> Start';
      document.getElementById('pomodoro-mode').innerHTML = 'Switch to Break';
      document.getElementById('pomodoro-mode-text').textContent = 'Focus Session';
      const circle = document.getElementById('pomodoro-circle');
      if (circle) circle.style.stroke = 'var(--primary-color)';
      document.querySelectorAll('.pomo-preset-btn').forEach(b => b.classList.toggle('active', b === btn));
      saveSettings();
      updateDisplay();
    };
  });

  document.querySelectorAll('#pomo-sound-chips .px-filter-chip').forEach(chip => {
    chip.onclick = () => {
      triggerHaptic('selection');
      const sound = chip.getAttribute('data-sound');
      document.querySelectorAll('#pomo-sound-chips .px-filter-chip').forEach(c => c.classList.toggle('active', c === chip));
      startAmbientSound(sound);
    };
  });

  if (!window._pomodoroListenersAdded) {
    window.addEventListener('ai_start_pomodoro', (e) => {
      clearInterval(timerInterval);
      isRunning = false;

      const sprintMins = (e.detail && e.detail.minutes)
        ? Math.max(1, Math.min(180, parseInt(e.detail.minutes, 10) || workMinutes))
        : workMinutes;
      activeSessionMinutes = sprintMins;
      timeLeft = sprintMins * 60;
      mode = 'work';

      document.getElementById('pomodoro-mode').innerHTML = 'Switch to Break';
      document.getElementById('pomodoro-mode-text').textContent = 'Focus Session';
      const circle = document.getElementById('pomodoro-circle');
      if (circle) circle.style.stroke = 'var(--primary-color)';

      updateDisplay();
      toggleTimer();
    });

    window.addEventListener('ai_pause_pomodoro', () => {
      if (isRunning) {
        toggleTimer();
      }
    });

    window.addEventListener('ai_reset_pomodoro', () => {
      resetTimer();
    });
    window._pomodoroListenersAdded = true;
  }

  // Settings Logic
  const settingsBtn = document.getElementById('pomodoro-settings-btn');
  const settingsPanel = document.getElementById('pomodoro-settings-panel');
  const saveBtn = document.getElementById('pomodoro-save-settings');

  if (settingsBtn && settingsPanel) {
    settingsBtn.onclick = () => {
      settingsPanel.style.display = settingsPanel.style.display === 'none' ? 'block' : 'none';
    };
  }

  if (saveBtn) {
    saveBtn.onclick = () => {
      const focusVal = parseInt(document.getElementById('pomo-focus-input').value, 10);
      const breakVal = parseInt(document.getElementById('pomo-break-input').value, 10);
      if (!isNaN(focusVal) && focusVal > 0 && focusVal <= 180) workMinutes = focusVal;
      if (!isNaN(breakVal) && breakVal > 0 && breakVal <= 60) breakMinutes = breakVal;

      saveSettings();
      if (settingsPanel) settingsPanel.style.display = 'none';
      showToast('Settings saved');

      if (!isRunning) {
        activeSessionMinutes = workMinutes;
        timeLeft = (mode === 'work' ? workMinutes : breakMinutes) * 60;
        updateDisplay();
      }
    };
  }

  timeLeft = (mode === 'work' ? workMinutes : breakMinutes) * 60;
  updateDisplay();
  renderHistory();
}

function loadSettings() {
  try {
    const stored = localStorage.getItem('pomoSettings');
    if (stored) {
      const s = JSON.parse(stored);
      if (s.work > 0) workMinutes = s.work;
      if (s.break > 0) breakMinutes = s.break;
      const focusInp = document.getElementById('pomo-focus-input');
      const breakInp = document.getElementById('pomo-break-input');
      if (focusInp) focusInp.value = workMinutes;
      if (breakInp) breakInp.value = breakMinutes;
    }
  } catch (_) {}
}

function saveSettings() {
  localStorage.setItem('pomoSettings', JSON.stringify({ work: workMinutes, break: breakMinutes }));
}

function loadHistory() {
  try {
    const stored = localStorage.getItem('pomoHistory');
    if (stored) {
      const parsed = JSON.parse(stored);
      const cutoff = Date.now() - (24 * 60 * 60 * 1000);
      history = Array.isArray(parsed) ? parsed.filter(h => h && h.timestamp >= cutoff) : [];
      saveHistory();
    }
  } catch (_) {
    history = [];
  }
}

function saveHistory() {
  localStorage.setItem('pomoHistory', JSON.stringify(history));
}

function recordSession() {
  if (mode !== 'work') return;
  const totalSeconds = activeSessionMinutes * 60;
  const elapsedSeconds = totalSeconds - timeLeft;
  const elapsedMinutes = Math.floor(elapsedSeconds / 60);

  if (elapsedMinutes > 0) {
    history.push({
      timestamp: Date.now(),
      duration: elapsedMinutes
    });
    saveHistory();
    renderHistory();
  }
}

function toggleTimer() {
  const btn = document.getElementById('pomodoro-start');
  triggerHaptic('light');
  if (isRunning) {
    clearInterval(timerInterval);
    endTimeMs = null;
    btn.innerHTML = '<i class="fa-solid fa-play"></i> Start';
  } else {
    endTimeMs = Date.now() + timeLeft * 1000;
    timerInterval = setInterval(tick, 500);
    btn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause';
    if (activeSound !== 'off' && !ambientCtx) {
      startAmbientSound(activeSound);
    }
  }
  isRunning = !isRunning;
}

function resetTimer() {
  clearInterval(timerInterval);
  stopAmbientSound();
  if (isRunning || timeLeft < (mode === 'work' ? activeSessionMinutes * 60 : breakMinutes * 60)) {
    recordSession();
  }

  isRunning = false;
  endTimeMs = null;
  activeSessionMinutes = workMinutes;
  timeLeft = (mode === 'work' ? workMinutes : breakMinutes) * 60;
  document.getElementById('pomodoro-start').innerHTML = '<i class="fa-solid fa-play"></i> Start';
  updateDisplay();
}

function toggleMode(skipRecord = false) {
  if (!skipRecord && (isRunning || timeLeft < (mode === 'work' ? activeSessionMinutes * 60 : breakMinutes * 60))) {
    recordSession();
  }

  mode = mode === 'work' ? 'break' : 'work';
  document.getElementById('pomodoro-mode').innerHTML = mode === 'work' ? 'Switch to Break' : 'Switch to Work';
  document.getElementById('pomodoro-mode-text').textContent = mode === 'work' ? 'Focus Session' : 'Break Time';

  const circle = document.getElementById('pomodoro-circle');
  if (circle) {
    circle.style.stroke = mode === 'work' ? 'var(--primary-color)' : 'var(--success-color)';
  }

  clearInterval(timerInterval);
  isRunning = false;
  endTimeMs = null;
  activeSessionMinutes = workMinutes;
  timeLeft = (mode === 'work' ? workMinutes : breakMinutes) * 60;
  document.getElementById('pomodoro-start').innerHTML = '<i class="fa-solid fa-play"></i> Start';
  updateDisplay();
}

function playCompletionBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    osc.connect(ctx.destination);
    osc.frequency.value = 800;
    osc.start();
    setTimeout(() => {
      try { osc.stop(); ctx.close(); } catch (_) {}
    }, 500);
  } catch (_) {}
}

function tick() {
  const remaining = endTimeMs ? Math.max(0, Math.ceil((endTimeMs - Date.now()) / 1000)) : Math.max(0, timeLeft - 1);
  if (remaining > 0) {
    if (remaining !== timeLeft) {
      timeLeft = remaining;
      updateDisplay();
    }
    return;
  }

  timeLeft = 0;
  updateDisplay();
  clearInterval(timerInterval);
  isRunning = false;
  endTimeMs = null;

  playCompletionBeep();

  if (mode === 'work') {
    const completedMins = activeSessionMinutes;
    recordSession();
    triggerAutomationEvent('pomodoro_completed', { minutes: completedMins });
    customAlert('Focus session complete! Great job!');
  } else {
    customAlert('Break over! Back to work.');
  }
  // Pass skipRecord=true so the completed focus session is not recorded twice
  toggleMode(true);
}

function updateDisplay() {
  const m = Math.floor(timeLeft / 60).toString().padStart(2, '0');
  const s = (timeLeft % 60).toString().padStart(2, '0');
  document.getElementById('pomodoro-display').textContent = `${m}:${s}`;

  const total = (mode === 'work' ? activeSessionMinutes : breakMinutes) * 60;
  const progress = total > 0 ? timeLeft / total : 0;
  const circumference = 2 * Math.PI * 90;
  const offset = circumference - (progress * circumference);

  const circle = document.getElementById('pomodoro-circle');
  if (circle) {
    circle.style.strokeDashoffset = offset;
  }
}

function renderHistory() {
  const container = document.getElementById('pomodoro-sessions');
  const totalDisplay = document.getElementById('pomodoro-total-time');
  if (!container || !totalDisplay) return;

  container.innerHTML = '';

  let totalMin = 0;
  const sorted = [...history].sort((a, b) => b.timestamp - a.timestamp);

  sorted.forEach(h => {
    totalMin += h.duration;

    const d = new Date(h.timestamp);
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const item = document.createElement('div');
    item.style.display = 'flex';
    item.style.justifyContent = 'space-between';
    item.style.alignItems = 'center';
    item.style.padding = '8px 12px';
    item.style.background = 'var(--btn-secondary-bg)';
    item.style.borderRadius = '6px';

    item.innerHTML = `
      <span style="color: var(--text-muted); font-size: 0.9rem;">${timeStr}</span>
      <span style="color: var(--text-main); font-weight: 500;">+${h.duration}m</span>
    `;

    container.appendChild(item);
  });

  if (sorted.length === 0) {
    container.innerHTML = '<div style="text-align: center; color: var(--text-muted); font-size: 0.9rem; margin-top: 1rem;">No focus sessions yet</div>';
  }

  totalDisplay.textContent = `${totalMin}m Focused`;
}

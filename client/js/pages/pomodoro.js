import { customAlert, showToast } from '../components/ui.js';
import { triggerAutomationEvent } from './automations.js';

let timerInterval;
let workMinutes = 25;
let breakMinutes = 5;
let timeLeft = 0;
let isRunning = false;
let mode = 'work'; // work or break
let history = []; // { timestamp, duration }

export function initPomodoro() {
  loadSettings();
  loadHistory();

  document.getElementById('pomodoro-start').onclick = toggleTimer;
  document.getElementById('pomodoro-reset').onclick = resetTimer;
  document.getElementById('pomodoro-mode').onclick = () => toggleMode(false);

  if (!window._pomodoroListenersAdded) {
    window.addEventListener('ai_start_pomodoro', (e) => {
      if (e.detail && e.detail.minutes) {
        workMinutes = Math.max(1, parseInt(e.detail.minutes, 10) || 25);
        timeLeft = workMinutes * 60;
      }
      mode = 'work';

      document.getElementById('pomodoro-mode').innerHTML = 'Switch to Break';
      document.getElementById('pomodoro-mode-text').textContent = 'Focus Session';
      const circle = document.getElementById('pomodoro-circle');
      if (circle) circle.style.stroke = 'var(--primary-color)';

      updateDisplay();
      if (!isRunning) {
        toggleTimer();
      }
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
  const totalSeconds = workMinutes * 60;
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
  if (isRunning) {
    clearInterval(timerInterval);
    btn.innerHTML = '<i class="fa-solid fa-play"></i> Start';
  } else {
    timerInterval = setInterval(tick, 1000);
    btn.innerHTML = '<i class="fa-solid fa-pause"></i> Pause';
  }
  isRunning = !isRunning;
}

function resetTimer() {
  clearInterval(timerInterval);
  if (isRunning || timeLeft < (mode === 'work' ? workMinutes * 60 : breakMinutes * 60)) {
    recordSession();
  }

  isRunning = false;
  timeLeft = (mode === 'work' ? workMinutes : breakMinutes) * 60;
  document.getElementById('pomodoro-start').innerHTML = '<i class="fa-solid fa-play"></i> Start';
  updateDisplay();
}

function toggleMode(skipRecord = false) {
  if (!skipRecord && (isRunning || timeLeft < (mode === 'work' ? workMinutes * 60 : breakMinutes * 60))) {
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
  if (timeLeft > 0) {
    timeLeft--;
    updateDisplay();
  } else {
    clearInterval(timerInterval);
    isRunning = false;

    playCompletionBeep();

    if (mode === 'work') {
      recordSession();
      triggerAutomationEvent('pomodoro_completed', { minutes: workMinutes });
      customAlert('Focus session complete! Great job!');
    } else {
      customAlert('Break over! Back to work.');
    }
    // Pass skipRecord=true so the completed focus session is not recorded twice
    toggleMode(true);
  }
}

function updateDisplay() {
  const m = Math.floor(timeLeft / 60).toString().padStart(2, '0');
  const s = (timeLeft % 60).toString().padStart(2, '0');
  document.getElementById('pomodoro-display').textContent = `${m}:${s}`;

  const total = (mode === 'work' ? workMinutes : breakMinutes) * 60;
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

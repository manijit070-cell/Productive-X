import { api } from './api.js';
import {
  showToast,
  customConfirm,
  openTaskModal,
  openExpenseModal,
  openGoalModal,
  openHabitModal,
  escapeHtml
} from './components/ui.js';
import { initPomodoro } from './pages/pomodoro.js';
import { initFitness, exportFitnessHistory } from './pages/fitness.js';
import { initAutomations, startAutomationScheduler, triggerAutomationEvent } from './pages/automations.js';
import { initAI } from './ai.js';
import { MotionKit } from './animations.js';
import {
  initCapacitorBridge,
  triggerHaptic,
  getApiBaseUrl,
  setApiBaseUrl,
  getDefaultNativeApiUrl,
  isNativeCapacitor
} from './capacitor-bridge.js';

document.addEventListener('DOMContentLoaded', async () => {
  if (!api.token) {
    window.location.href = 'index.html';
    return;
  }

  // Start profile loading
  const loadProfilePromise = api.getProfile().then(profileRes => {
    if (profileRes && profileRes.success) {
      const displayName = (profileRes.name || profileRes.data?.name || 'User').trim() || 'User';
      document.getElementById('user-name-display').textContent = displayName;
      document.getElementById('user-avatar').textContent = displayName.charAt(0).toUpperCase();
      const heroGreeting = document.getElementById('dash-greeting-title');
      if (heroGreeting) {
        const greetingHour = new Date().getHours();
        let prefix = 'Good morning';
        if (greetingHour >= 12 && greetingHour < 17) prefix = 'Good afternoon';
        else if (greetingHour >= 17 && greetingHour < 22) prefix = 'Good evening';
        else if (greetingHour >= 22 || greetingHour < 5) prefix = 'Night owl mode';
        heroGreeting.textContent = `${prefix}, ${displayName} ✨`;
      }
    }
  }).catch(error => {
    console.error(error);
    showToast('Failed to load profile', 'error');
  });

  // Global Navigation with Framer Motion transitions
  const navItems = document.querySelectorAll('.nav-item[data-target], .bottom-nav-item[data-target], .mobile-more-item[data-target]');
  const sections = document.querySelectorAll('.module-section');
  const pageTitle = document.getElementById('page-title');
  const loadedModules = new Set();
  const modulePromises = new Map();
  const mobileMoreModal = document.getElementById('mobile-more-modal');

  let currentModule = 'dashboard';

  window.navigateToModule = async function(target) {
    if (!target) return;
    currentModule = target;
    triggerHaptic('selection');

    document.querySelectorAll('.nav-item, .bottom-nav-item').forEach(nav => {
      if (nav.getAttribute('data-target') === target) {
        nav.classList.add('active');
        if (nav.classList.contains('bottom-nav-item') && typeof nav.scrollIntoView === 'function') {
          try {
            nav.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
          } catch (_) {}
        }
      } else {
        nav.classList.remove('active');
      }
    });

    if (mobileMoreModal && mobileMoreModal.classList.contains('active')) {
      mobileMoreModal.classList.remove('active');
    }

    const targetSection = document.getElementById(`module-${target}`);
    if (targetSection) {
      sections.forEach(sec => sec.classList.remove('active'));
      targetSection.classList.add('active');
      MotionKit.pageTransition(targetSection);
    }

    const navItem = document.querySelector(`.nav-item[data-target="${target}"]`);
    if (navItem && pageTitle) {
      pageTitle.textContent = navItem.textContent.trim();
    }

    if (target === 'dashboard') {
      await loadDashboard();
    } else if (!loadedModules.has(target)) {
      if (!modulePromises.has(target)) {
        let promise = Promise.resolve();
        if (target === 'tasks') promise = import('./pages/tasks.js').then(m => m.initTasks());
        else if (target === 'expenses') promise = import('./pages/expenses.js').then(m => m.initExpenses());
        else if (target === 'goals') promise = import('./pages/goals.js').then(m => m.initGoals());
        else if (target === 'habits') promise = import('./pages/habits.js').then(m => m.initHabits());
        else if (target === 'notes') promise = import('./pages/notes.js').then(m => m.initNotes());
        else if (target === 'pomodoro') promise = Promise.resolve(initPomodoro());
        else if (target === 'fitness') promise = Promise.resolve().then(() => Promise.all([initFitness(), initAutomations()]));

        modulePromises.set(target, promise.then(() => {
          loadedModules.add(target);
        }).catch((err) => {
          modulePromises.delete(target);
          throw err;
        }));
      }
      await modulePromises.get(target);
    } else if (target === 'notes') {
      window.dispatchEvent(new Event('notes_visible'));
    }
  };

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const target = item.getAttribute('data-target');
      window.navigateToModule(target);
    });
  });

  // Logout
  function handleLogout() {
    api.setToken(null);
    window.location.href = 'index.html';
  }
  document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('mobile-logout-btn')?.addEventListener('click', handleLogout);

  // Mobile More Modal Toggle + Quick Actions
  const btnMobileMore = document.getElementById('btn-mobile-more');
  const btnCloseMore = document.getElementById('btn-close-more');

  if (btnMobileMore && btnCloseMore && mobileMoreModal) {
    btnMobileMore.addEventListener('click', () => {
      triggerHaptic('light');
      mobileMoreModal.classList.add('active');
    });
    btnCloseMore.addEventListener('click', () => {
      mobileMoreModal.classList.remove('active');
    });
    mobileMoreModal.addEventListener('click', (e) => {
      if (e.target === mobileMoreModal) {
        mobileMoreModal.classList.remove('active');
      }
    });
  }

  document.getElementById('user-avatar')?.addEventListener('click', () => {
    if (window.innerWidth <= 768) {
      window.navigateToModule('settings');
    }
  });

  async function runQuickTaskCreate() {
    const data = await openTaskModal();
    if (!data) return;
    try {
      await api.createTask(data);
      showToast('Task added to your workspace');
      window.dispatchEvent(new Event('ai_refresh_tasks'));
      window.dispatchEvent(new Event('ai_refresh_dashboard'));
    } catch (err) {
      showToast(err.message || 'Failed to add task', 'error');
    }
  }

  async function runQuickExpenseCreate(type = 'Expense') {
    const data = await openExpenseModal(type);
    if (!data) return;
    try {
      await api.createExpense({ ...data, description: data.category });
      showToast(`${data.type} logged`);
      if (data.type === 'Expense') {
        triggerAutomationEvent('expense_added', { amount: data.amount, category: data.category });
      }
      window.dispatchEvent(new Event('ai_refresh_expenses'));
      window.dispatchEvent(new Event('ai_refresh_dashboard'));
    } catch (err) {
      showToast(err.message || 'Failed to log transaction', 'error');
    }
  }

  async function runQuickNoteCreate() {
    try {
      await api.createNote({ title: 'Quick Note', content: 'Tap to edit...', colorLabel: '#1E293B' });
      showToast('Note created');
      await window.navigateToModule('notes');
      window.dispatchEvent(new Event('ai_refresh_notes'));
    } catch (err) {
      showToast(err.message || 'Failed to create note', 'error');
    }
  }

  function openQuickCaptureSheet() {
    triggerHaptic('light');
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const content = document.createElement('div');
    content.className = 'modal-content';
    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');
    content.setAttribute('aria-label', 'Quick Create');

    content.innerHTML = `
      <div class="px-sheet-header">
        <h3 class="px-sheet-title">Quick Capture</h3>
        <button type="button" class="btn-icon-ghost qc-close" aria-label="Close"><i class="fa-solid fa-times"></i></button>
      </div>
      <div class="command-list">
        <button type="button" class="command-row" data-action="task">
          <span class="command-row-left">
            <span class="command-row-icon"><i class="fa-solid fa-circle-check"></i></span>
            <span><strong>New Task</strong><br><small style="color:var(--text-muted)">Title, priority, status &amp; due date</small></span>
          </span>
          <i class="fa-solid fa-chevron-right" style="color:var(--text-muted)"></i>
        </button>
        <button type="button" class="command-row" data-action="expense">
          <span class="command-row-left">
            <span class="command-row-icon" style="color:#f43f5e;background:rgba(244,63,94,0.16);"><i class="fa-solid fa-wallet"></i></span>
            <span><strong>Log Expense / Income</strong><br><small style="color:var(--text-muted)">Quick category chips &amp; keypad entry</small></span>
          </span>
          <i class="fa-solid fa-chevron-right" style="color:var(--text-muted)"></i>
        </button>
        <button type="button" class="command-row" data-action="goal">
          <span class="command-row-left">
            <span class="command-row-icon" style="color:#a78bfa;background:rgba(139,92,246,0.16);"><i class="fa-solid fa-bullseye"></i></span>
            <span><strong>New Goal Milestone</strong><br><small style="color:var(--text-muted)">Set target date &amp; progress</small></span>
          </span>
          <i class="fa-solid fa-chevron-right" style="color:var(--text-muted)"></i>
        </button>
        <button type="button" class="command-row" data-action="habit">
          <span class="command-row-left">
            <span class="command-row-icon" style="color:#fbbf24;background:rgba(245,158,11,0.16);"><i class="fa-solid fa-fire"></i></span>
            <span><strong>New Daily Habit</strong><br><small style="color:var(--text-muted)">Build consistency &amp; streaks</small></span>
          </span>
          <i class="fa-solid fa-chevron-right" style="color:var(--text-muted)"></i>
        </button>
        <button type="button" class="command-row" data-action="note">
          <span class="command-row-left">
            <span class="command-row-icon" style="color:#34d399;background:rgba(16,185,129,0.16);"><i class="fa-solid fa-note-sticky"></i></span>
            <span><strong>Quick Note</strong><br><small style="color:var(--text-muted)">Capture an idea immediately</small></span>
          </span>
          <i class="fa-solid fa-chevron-right" style="color:var(--text-muted)"></i>
        </button>
        <button type="button" class="command-row" data-action="focus">
          <span class="command-row-left">
            <span class="command-row-icon"><i class="fa-solid fa-stopwatch"></i></span>
            <span><strong>Start 25m Focus Sprint</strong><br><small style="color:var(--text-muted)">Jump into Pomodoro timer</small></span>
          </span>
          <i class="fa-solid fa-chevron-right" style="color:var(--text-muted)"></i>
        </button>
      </div>
    `;

    overlay.appendChild(content);
    document.body.appendChild(overlay);
    void overlay.offsetWidth;
    overlay.classList.add('active');

    const close = () => {
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 300);
    };

    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    content.querySelector('.qc-close').onclick = close;
    content.querySelectorAll('.command-row').forEach(row => {
      row.onclick = async () => {
        const action = row.getAttribute('data-action');
        close();
        if (action === 'task') await runQuickTaskCreate();
        else if (action === 'expense') await runQuickExpenseCreate('Expense');
        else if (action === 'note') await runQuickNoteCreate();
        else if (action === 'goal') {
          const g = await openGoalModal();
          if (g) {
            await api.createGoal(g);
            showToast('Goal added');
            window.dispatchEvent(new Event('ai_refresh_goals'));
            window.dispatchEvent(new Event('ai_refresh_dashboard'));
          }
        } else if (action === 'habit') {
          const name = await openHabitModal();
          if (name) {
            await api.createHabit({ name });
            showToast('Habit added');
            window.dispatchEvent(new Event('ai_refresh_habits'));
            window.dispatchEvent(new Event('ai_refresh_dashboard'));
          }
        } else if (action === 'focus') {
          await window.navigateToModule('pomodoro');
          window.dispatchEvent(new CustomEvent('ai_start_pomodoro', { detail: { minutes: 25 } }));
        }
      };
    });
  }

  function openQuickCommandSheet() {
    triggerHaptic('light');
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const content = document.createElement('div');
    content.className = 'modal-content';
    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');
    content.setAttribute('aria-label', 'Quick Search and Navigation');

    const ITEMS = [
      { label: 'Home Dashboard', sub: 'Overview, momentum & analytics', icon: 'fa-house', target: 'dashboard' },
      { label: 'Tasks & Kanban', sub: 'Priorities, statuses & deadlines', icon: 'fa-circle-check', target: 'tasks' },
      { label: 'Money & Expenses', sub: 'Income, spending & budget tracker', icon: 'fa-wallet', target: 'expenses' },
      { label: 'Focus Pomodoro', sub: 'Timer presets & ambient sounds', icon: 'fa-stopwatch', target: 'pomodoro' },
      { label: 'Goals & Milestones', sub: 'Track progress & deadlines', icon: 'fa-bullseye', target: 'goals' },
      { label: 'Daily Habits', sub: 'Streaks & 7-day history', icon: 'fa-fire', target: 'habits' },
      { label: 'Notes', sub: 'Pinned & color-coded notes', icon: 'fa-note-sticky', target: 'notes' },
      { label: 'Sage AI & Fitness', sub: 'Workouts, nutrition & automations', icon: 'fa-wand-magic-sparkles', target: 'fitness' },
      { label: 'Settings', sub: 'Theme, voices, server URL & backup', icon: 'fa-gear', target: 'settings' }
    ];

    content.innerHTML = `
      <div class="px-sheet-header">
        <h3 class="px-sheet-title">Jump To</h3>
        <button type="button" class="btn-icon-ghost cmd-close" aria-label="Close"><i class="fa-solid fa-times"></i></button>
      </div>
      <div class="px-search-box" style="margin-bottom: 0.9rem;">
        <i class="fa-solid fa-magnifying-glass"></i>
        <input type="search" class="cmd-search-inp" placeholder="Search modules or type a command..." autocomplete="off">
      </div>
      <div class="command-list"></div>
    `;

    overlay.appendChild(content);
    document.body.appendChild(overlay);
    void overlay.offsetWidth;
    overlay.classList.add('active');

    const inp = content.querySelector('.cmd-search-inp');
    const list = content.querySelector('.command-list');

    const close = () => {
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 300);
    };

    const renderList = (query = '') => {
      const q = query.trim().toLowerCase();
      const filtered = ITEMS.filter(i => !q || i.label.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q));
      list.innerHTML = filtered.map(item => `
        <button type="button" class="command-row" data-target="${item.target}">
          <span class="command-row-left">
            <span class="command-row-icon"><i class="fa-solid ${item.icon}"></i></span>
            <span><strong>${escapeHtml(item.label)}</strong><br><small style="color:var(--text-muted)">${escapeHtml(item.sub)}</small></span>
          </span>
          <i class="fa-solid fa-arrow-right" style="color:var(--text-muted)"></i>
        </button>
      `).join('');

      list.querySelectorAll('.command-row').forEach(btn => {
        btn.onclick = () => {
          const target = btn.getAttribute('data-target');
          close();
          window.navigateToModule(target);
        };
      });
    };

    renderList();
    setTimeout(() => inp.focus(), 80);
    inp.oninput = () => renderList(inp.value);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    content.querySelector('.cmd-close').onclick = close;
  }

  document.getElementById('btn-quick-capture')?.addEventListener('click', openQuickCaptureSheet);
  document.getElementById('btn-quick-command')?.addEventListener('click', openQuickCommandSheet);

  document.getElementById('more-quick-task')?.addEventListener('click', () => {
    mobileMoreModal?.classList.remove('active');
    runQuickTaskCreate();
  });
  document.getElementById('more-quick-expense')?.addEventListener('click', () => {
    mobileMoreModal?.classList.remove('active');
    runQuickExpenseCreate('Expense');
  });
  document.getElementById('more-quick-note')?.addEventListener('click', () => {
    mobileMoreModal?.classList.remove('active');
    runQuickNoteCreate();
  });
  document.getElementById('more-quick-sage')?.addEventListener('click', () => {
    mobileMoreModal?.classList.remove('active');
    const chatPanel = document.getElementById('ai-chat-panel');
    if (chatPanel) {
      chatPanel.style.display = 'flex';
      document.getElementById('ai-chat-input')?.focus();
    }
  });

  // Theme & Settings Logic
  const themeBtn = document.getElementById('theme-toggle-btn');
  const themeCheckbox = document.getElementById('theme-toggle');
  const notificationsCheckbox = document.getElementById('notifications-toggle');

  function setTheme(theme, persistToServer = false) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);

    if (theme === 'light') {
      if (themeBtn) {
        themeBtn.innerHTML = '<i class="fa-solid fa-sun"></i>';
        themeBtn.setAttribute('aria-label', 'Switch to dark mode');
      }
      if (themeCheckbox) themeCheckbox.checked = false;
    } else {
      if (themeBtn) {
        themeBtn.innerHTML = '<i class="fa-solid fa-moon"></i>';
        themeBtn.setAttribute('aria-label', 'Switch to light mode');
      }
      if (themeCheckbox) themeCheckbox.checked = true;
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#edf2fb' : '#040712');
    }

    if (persistToServer) {
      api.updateSettings({ darkMode: theme === 'dark' }).catch(() => {});
    }

    window.dispatchEvent(new Event('themeChanged'));
  }

  const savedTheme = localStorage.getItem('theme') || 'dark';
  setTheme(savedTheme);

  themeBtn?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    setTheme(current === 'light' ? 'dark' : 'light', true);
  });

  themeCheckbox?.addEventListener('change', (e) => {
    setTheme(e.target.checked ? 'dark' : 'light', true);
  });

  notificationsCheckbox?.addEventListener('change', async (e) => {
    try {
      await api.updateSettings({ notificationsEnabled: e.target.checked });
      showToast('Notification preference updated');
    } catch (err) {
      showToast(err.message || 'Failed to update preference', 'error');
    }
  });

  // Load persisted settings from backend
  api.getSettings().then(res => {
    if (res && res.success && res.data) {
      if (notificationsCheckbox) {
        notificationsCheckbox.checked = res.data.notificationsEnabled !== false;
      }
      if (!localStorage.getItem('theme') && typeof res.data.darkMode === 'boolean') {
        setTheme(res.data.darkMode ? 'dark' : 'light');
      }
    }
  }).catch(() => {});

  // Real JSON Workspace Backup
  const backupBtn = document.getElementById('btn-backup-data');
  backupBtn?.addEventListener('click', async () => {
    const originalHtml = backupBtn.innerHTML;
    backupBtn.disabled = true;
    backupBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Exporting...';
    try {
      const res = await api.exportBackup();
      if (res && res.success) {
        const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `productivex-backup-${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('Workspace backup downloaded!');
      }
    } catch (err) {
      showToast(err.message || 'Backup failed', 'error');
    } finally {
      backupBtn.disabled = false;
      backupBtn.innerHTML = originalHtml;
    }
  });

  // Real Account Deletion
  const deleteAccountBtn = document.getElementById('btn-delete-account');
  deleteAccountBtn?.addEventListener('click', async () => {
    const confirmed = await customConfirm('Permanently delete your account and all workspace data? This cannot be undone.');
    if (!confirmed) return;

    try {
      await api.deleteAccount();
      api.setToken(null);
      localStorage.removeItem('pomoHistory');
      localStorage.removeItem('pomoSettings');
      showToast('Account deleted successfully');
      setTimeout(() => { window.location.href = 'index.html'; }, 800);
    } catch (err) {
      showToast(err.message || 'Failed to delete account', 'error');
    }
  });

  // Mobile / Capacitor API Server URL Settings
  const apiUrlInput = document.getElementById('api-server-url-input');
  const saveApiUrlBtn = document.getElementById('btn-save-api-url');
  const resetApiUrlBtn = document.getElementById('btn-reset-api-url');
  if (apiUrlInput) {
    apiUrlInput.value = getApiBaseUrl();
  }
  saveApiUrlBtn?.addEventListener('click', () => {
    const val = apiUrlInput?.value.trim() || '';
    if (val && !val.startsWith('http://') && !val.startsWith('https://') && val !== '/api') {
      showToast('Enter a valid URL starting with https:// or http:// (or /api)', 'error');
      return;
    }
    setApiBaseUrl(val);
    showToast('Server URL saved');
  });
  resetApiUrlBtn?.addEventListener('click', () => {
    setApiBaseUrl('');
    if (apiUrlInput) apiUrlInput.value = isNativeCapacitor() ? getDefaultNativeApiUrl() : '/api';
    showToast('Server URL reset to default');
  });

  initCapacitorBridge({
    onBackPress: () => {
      const openOverlay = document.querySelector('.modal-overlay.active');
      if (openOverlay) {
        openOverlay.classList.remove('active');
        return true;
      }
      const chatPanel = document.getElementById('ai-chat-panel');
      if (chatPanel && chatPanel.style.display === 'flex') {
        chatPanel.style.display = 'none';
        return true;
      }
      if (currentModule !== 'dashboard') {
        window.navigateToModule('dashboard');
        return true;
      }
      return false;
    }
  });

  // Initial load
  const loadDashboardPromise = loadDashboard();

  Promise.all([loadProfilePromise, loadDashboardPromise]).then(() => {
    const loader = document.getElementById('app-loader');
    if (loader) {
      loader.classList.add('hidden');
      setTimeout(() => loader.remove(), 400);
    }
  });

  initAI();
  startAutomationScheduler();
  window.addEventListener('ai_refresh_dashboard', loadDashboard);

  const exportFitnessBtn = document.getElementById('btn-export-fitness');
  if (exportFitnessBtn) {
    exportFitnessBtn.onclick = exportFitnessHistory;
  }
});

async function loadDashboard() {
  try {
    const [res, tasksRes] = await Promise.all([
      api.getDashboardSummary(),
      api.getTasks()
    ]);
    if (res.success && tasksRes.success) {
      const data = res.data;
      const tasks = tasksRes.data;
      import('./pages/dashboard.js').then(m => m.renderDashboard(data, tasks));
    }
  } catch (error) {
    console.error(error);
  }
}


// Keyboard accessibility for custom [role="button"] nav controls & modal Escape handling
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const mobileMoreModal = document.getElementById('mobile-more-modal');
    if (mobileMoreModal?.classList.contains('active')) {
      mobileMoreModal.classList.remove('active');
    }
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target?.matches?.('.nav-item, .bottom-nav-item, .mobile-more-item')) {
    e.preventDefault();
    e.target.click();
  }
});

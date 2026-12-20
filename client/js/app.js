import { api } from './api.js';
import { showToast, customConfirm } from './components/ui.js';
import { initPomodoro } from './pages/pomodoro.js';
import { initFitness, exportFitnessHistory } from './pages/fitness.js';
import { initAutomations, startAutomationScheduler } from './pages/automations.js';
import { initAI } from './ai.js';
import { MotionKit } from './animations.js';

document.addEventListener('DOMContentLoaded', async () => {
  if (!api.token) {
    window.location.href = '/index.html';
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

  window.navigateToModule = async function(target) {
    if (!target) return;

    document.querySelectorAll('.nav-item, .bottom-nav-item').forEach(nav => {
      if (nav.getAttribute('data-target') === target) {
        nav.classList.add('active');
      } else {
        nav.classList.remove('active');
      }
    });

    const moreItem = document.querySelector(`.mobile-more-item[data-target="${target}"]`);
    if (moreItem) {
      document.getElementById('btn-mobile-more')?.classList.add('active');
    }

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
    window.location.href = '/index.html';
  }
  document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('mobile-logout-btn')?.addEventListener('click', handleLogout);

  // Mobile More Modal Toggle
  const btnMobileMore = document.getElementById('btn-mobile-more');
  const btnCloseMore = document.getElementById('btn-close-more');

  if (btnMobileMore && btnCloseMore && mobileMoreModal) {
    btnMobileMore.addEventListener('click', () => {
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
      setTimeout(() => { window.location.href = '/index.html'; }, 800);
    } catch (err) {
      showToast(err.message || 'Failed to delete account', 'error');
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

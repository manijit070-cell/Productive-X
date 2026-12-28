import { triggerHaptic } from '../capacitor-bridge.js';

export const escapeHtml = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

export const showToast = (message, type = 'success') => {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  let icon = 'fa-check-circle';
  if (type === 'error') icon = 'fa-circle-exclamation';
  if (type === 'warning') icon = 'fa-triangle-exclamation';

  const iconEl = document.createElement('i');
  iconEl.className = `fa-solid ${icon}`;
  const msgEl = document.createElement('span');
  msgEl.textContent = message || '';

  toast.appendChild(iconEl);
  toast.appendChild(msgEl);
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s ease forwards';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
};

export const customPrompt = (title, placeholder = '') => {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const content = document.createElement('div');
    content.className = 'modal-content custom-prompt-modal';
    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');

    content.innerHTML = `
      <h3 style="margin-bottom: 1rem; color: var(--text-main); font-weight: 600; font-size: 1.25rem;">${escapeHtml(title)}</h3>
      <div class="form-group" style="margin-bottom: 1.5rem;">
        <input type="text" class="form-control prompt-input" autocomplete="off" style="width: 100%; border-radius: 8px;" />
      </div>
      <div class="flex gap-2 justify-end">
        <button class="btn btn-secondary prompt-cancel">Cancel</button>
        <button class="btn btn-primary prompt-submit">Submit</button>
      </div>
    `;

    overlay.appendChild(content);
    document.body.appendChild(overlay);

    void overlay.offsetWidth;
    overlay.classList.add('active');

    const input = content.querySelector('.prompt-input');
    input.placeholder = placeholder || '';
    input.focus();

    let resolved = false;
    const cleanup = (val) => {
      if (resolved) return;
      resolved = true;
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 300);
      resolve(val);
    };

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup(null);
    });
    content.querySelector('.prompt-cancel').onclick = () => cleanup(null);
    content.querySelector('.prompt-submit').onclick = () => cleanup(input.value);

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') cleanup(input.value);
      if (e.key === 'Escape') cleanup(null);
    });
  });
};

export const customAlert = (message) => {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const content = document.createElement('div');
    content.className = 'modal-content custom-prompt-modal';
    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');

    content.innerHTML = `
      <h3 style="margin-bottom: 1.5rem; color: var(--text-main); font-weight: 600; font-size: 1.2rem;">${escapeHtml(message)}</h3>
      <div class="flex gap-2 justify-end">
        <button class="btn btn-primary alert-ok">OK</button>
      </div>
    `;

    overlay.appendChild(content);
    document.body.appendChild(overlay);

    void overlay.offsetWidth;
    overlay.classList.add('active');

    const btn = content.querySelector('.alert-ok');
    btn.focus();

    let resolved = false;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') cleanup();
    };
    const cleanup = () => {
      if (resolved) return;
      resolved = true;
      document.removeEventListener('keydown', onKeyDown);
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 300);
      resolve(true);
    };

    document.addEventListener('keydown', onKeyDown);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup();
    });
    btn.onclick = cleanup;
  });
};

export const customConfirm = (message) => {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const content = document.createElement('div');
    content.className = 'modal-content custom-prompt-modal';
    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');

    content.innerHTML = `
      <h3 style="margin-bottom: 1.5rem; color: var(--text-main); font-weight: 600; font-size: 1.2rem;">${escapeHtml(message)}</h3>
      <div class="flex gap-2 justify-end">
        <button class="btn btn-secondary confirm-cancel">Cancel</button>
        <button class="btn btn-danger confirm-ok">Confirm</button>
      </div>
    `;

    overlay.appendChild(content);
    document.body.appendChild(overlay);

    void overlay.offsetWidth;
    overlay.classList.add('active');

    const okBtn = content.querySelector('.confirm-ok');
    okBtn?.focus();

    let resolved = false;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };
    const cleanup = (result) => {
      if (resolved) return;
      resolved = true;
      document.removeEventListener('keydown', onKeyDown);
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 300);
      resolve(result);
    };

    document.addEventListener('keydown', onKeyDown);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup(false);
    });
    content.querySelector('.confirm-cancel').onclick = () => cleanup(false);
    okBtn.onclick = () => cleanup(true);
  });
};

window.showToast = showToast;
window.customPrompt = customPrompt;
window.customAlert = customAlert;
window.customConfirm = customConfirm;

function createSheetOverlay(ariaLabel) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const content = document.createElement('div');
  content.className = 'modal-content custom-prompt-modal';
  content.setAttribute('role', 'dialog');
  content.setAttribute('aria-modal', 'true');
  content.setAttribute('aria-label', ariaLabel);

  overlay.appendChild(content);
  document.body.appendChild(overlay);
  void overlay.offsetWidth;
  overlay.classList.add('active');
  return { overlay, content };
}

export const openTaskModal = (initialTask = null) => {
  return new Promise((resolve) => {
    const isEdit = Boolean(initialTask);
    const { overlay, content } = createSheetOverlay(isEdit ? 'Edit Task' : 'New Task');
    const initialDate = initialTask?.dueDate
      ? new Date(initialTask.dueDate).toISOString().split('T')[0]
      : '';
    let selectedPriority = initialTask?.priority || 'Medium';
    let selectedStatus = initialTask?.status || 'To Do';

    content.innerHTML = `
      <div class="px-sheet-header">
        <h3 class="px-sheet-title">${isEdit ? 'Edit Task' : 'New Task'}</h3>
        <button type="button" class="btn-icon-ghost sheet-close" aria-label="Close"><i class="fa-solid fa-times"></i></button>
      </div>
      <div class="form-group" style="margin-bottom: 1rem;">
        <label class="form-label">Task Title</label>
        <input type="text" class="form-control task-title-inp" placeholder="e.g. Finish project proposal" autocomplete="off" />
      </div>
      <div class="form-group" style="margin-bottom: 1rem;">
        <label class="form-label">Priority</label>
        <div class="px-segmented task-priority-seg">
          <button type="button" class="px-seg-btn ${selectedPriority === 'Low' ? 'active' : ''}" data-val="Low">Low</button>
          <button type="button" class="px-seg-btn ${selectedPriority === 'Medium' ? 'active' : ''}" data-val="Medium">Medium</button>
          <button type="button" class="px-seg-btn ${selectedPriority === 'High' ? 'active' : ''}" data-val="High">High</button>
        </div>
      </div>
      <div class="form-group" style="margin-bottom: 1rem;">
        <label class="form-label">Status</label>
        <div class="px-choice-grid task-status-grid">
          ${['To Do', 'In Progress', 'Review', 'Completed'].map(st =>
            `<button type="button" class="px-choice-pill ${selectedStatus === st ? 'active' : ''}" data-val="${st}">${st}</button>`
          ).join('')}
        </div>
      </div>
      <div class="form-group" style="margin-bottom: 1.35rem;">
        <label class="form-label">Due Date <span class="label-hint">(optional)</span></label>
        <div class="px-choice-grid" style="margin-bottom: 0.55rem;">
          <button type="button" class="px-choice-pill date-preset" data-days="0">Today</button>
          <button type="button" class="px-choice-pill date-preset" data-days="1">Tomorrow</button>
          <button type="button" class="px-choice-pill date-preset" data-days="7">+7 Days</button>
          <button type="button" class="px-choice-pill date-preset" data-days="-1">Clear</button>
        </div>
        <input type="date" class="form-control task-date-inp" />
      </div>
      <div class="flex gap-2 justify-end">
        <button type="button" class="btn btn-secondary sheet-cancel" style="flex: 1;">Cancel</button>
        <button type="button" class="btn btn-primary sheet-submit" style="flex: 2;">${isEdit ? 'Save Changes' : 'Add Task'}</button>
      </div>
    `;

    const titleInp = content.querySelector('.task-title-inp');
    const dateInp = content.querySelector('.task-date-inp');
    titleInp.value = initialTask?.title || '';
    dateInp.value = initialDate;
    setTimeout(() => titleInp.focus(), 80);

    content.querySelectorAll('.task-priority-seg .px-seg-btn').forEach(btn => {
      btn.onclick = () => {
        triggerHaptic('selection');
        selectedPriority = btn.getAttribute('data-val');
        content.querySelectorAll('.task-priority-seg .px-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      };
    });

    content.querySelectorAll('.task-status-grid .px-choice-pill').forEach(btn => {
      btn.onclick = () => {
        triggerHaptic('selection');
        selectedStatus = btn.getAttribute('data-val');
        content.querySelectorAll('.task-status-grid .px-choice-pill').forEach(b => b.classList.toggle('active', b === btn));
      };
    });

    content.querySelectorAll('.date-preset').forEach(btn => {
      btn.onclick = () => {
        triggerHaptic('selection');
        const days = parseInt(btn.getAttribute('data-days'), 10);
        if (days < 0) {
          dateInp.value = '';
        } else {
          const d = new Date();
          d.setDate(d.getDate() + days);
          dateInp.value = d.toISOString().split('T')[0];
        }
      };
    });

    let resolved = false;
    const cleanup = (val) => {
      if (resolved) return;
      resolved = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 320);
      resolve(val);
    };

    const submit = () => {
      const title = titleInp.value.trim();
      if (!title) {
        showToast('Please enter a task title', 'error');
        titleInp.focus();
        return;
      }
      triggerHaptic('light');
      cleanup({
        title,
        priority: selectedPriority,
        status: selectedStatus,
        dueDate: dateInp.value || null
      });
    };

    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(null);
      if (e.key === 'Enter' && document.activeElement === titleInp) submit();
    };
    document.addEventListener('keydown', onKey);

    overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(null); });
    content.querySelector('.sheet-close').onclick = () => cleanup(null);
    content.querySelector('.sheet-cancel').onclick = () => cleanup(null);
    content.querySelector('.sheet-submit').onclick = submit;
  });
};

export const openExpenseModal = (defaultType = 'Expense') => {
  return new Promise((resolve) => {
    const { overlay, content } = createSheetOverlay('Add Transaction');
    let selectedType = defaultType === 'Income' ? 'Income' : 'Expense';

    const EXPENSE_CATS = ['Food & Coffee', 'Transport', 'Shopping', 'Bills', 'Health', 'Entertainment'];
    const INCOME_CATS = ['Salary', 'Freelance', 'Investment', 'Bonus', 'Gift'];

    content.innerHTML = `
      <div class="px-sheet-header">
        <h3 class="px-sheet-title">Log Transaction</h3>
        <button type="button" class="btn-icon-ghost sheet-close" aria-label="Close"><i class="fa-solid fa-times"></i></button>
      </div>
      <div class="form-group" style="margin-bottom: 1rem;">
        <div class="px-segmented exp-type-seg">
          <button type="button" class="px-seg-btn ${selectedType === 'Expense' ? 'active' : ''}" data-val="Expense">Expense</button>
          <button type="button" class="px-seg-btn ${selectedType === 'Income' ? 'active' : ''}" data-val="Income">Income</button>
        </div>
      </div>
      <div class="form-group" style="margin-bottom: 1rem;">
        <label class="form-label">Amount (₹)</label>
        <input type="number" inputmode="decimal" step="any" min="0.01" class="form-control exp-amt-inp tabular-num" placeholder="0.00" style="font-size: 1.3rem !important; font-weight: 700;" />
      </div>
      <div class="form-group" style="margin-bottom: 0.75rem;">
        <label class="form-label">Quick Category</label>
        <div class="px-choice-grid exp-cat-chips"></div>
      </div>
      <div class="form-group" style="margin-bottom: 1.35rem;">
        <input type="text" class="form-control exp-cat-inp" placeholder="Or type custom category (e.g. Groceries)" autocomplete="off" />
      </div>
      <div class="flex gap-2 justify-end">
        <button type="button" class="btn btn-secondary sheet-cancel" style="flex: 1;">Cancel</button>
        <button type="button" class="btn btn-primary sheet-submit" style="flex: 2;">Save Transaction</button>
      </div>
    `;

    const amtInp = content.querySelector('.exp-amt-inp');
    const catInp = content.querySelector('.exp-cat-inp');
    const chipsWrap = content.querySelector('.exp-cat-chips');

    const renderChips = () => {
      const list = selectedType === 'Income' ? INCOME_CATS : EXPENSE_CATS;
      chipsWrap.innerHTML = list.map(c =>
        `<button type="button" class="px-choice-pill ${catInp.value === c ? 'active' : ''}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
      ).join('');
      chipsWrap.querySelectorAll('.px-choice-pill').forEach(pill => {
        pill.onclick = () => {
          triggerHaptic('selection');
          catInp.value = pill.getAttribute('data-cat');
          renderChips();
        };
      });
    };
    renderChips();
    setTimeout(() => amtInp.focus(), 80);

    content.querySelectorAll('.exp-type-seg .px-seg-btn').forEach(btn => {
      btn.onclick = () => {
        triggerHaptic('selection');
        selectedType = btn.getAttribute('data-val');
        content.querySelectorAll('.exp-type-seg .px-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderChips();
      };
    });

    let resolved = false;
    const cleanup = (val) => {
      if (resolved) return;
      resolved = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 320);
      resolve(val);
    };

    const submit = () => {
      const amount = parseFloat(amtInp.value);
      const category = catInp.value.trim();
      if (isNaN(amount) || amount <= 0) {
        showToast('Please enter a valid positive amount', 'error');
        amtInp.focus();
        return;
      }
      if (!category) {
        showToast('Please select or enter a category', 'error');
        catInp.focus();
        return;
      }
      triggerHaptic('success');
      cleanup({ type: selectedType, category, amount });
    };

    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(null);
      if (e.key === 'Enter' && (document.activeElement === amtInp || document.activeElement === catInp)) submit();
    };
    document.addEventListener('keydown', onKey);

    overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(null); });
    content.querySelector('.sheet-close').onclick = () => cleanup(null);
    content.querySelector('.sheet-cancel').onclick = () => cleanup(null);
    content.querySelector('.sheet-submit').onclick = submit;
  });
};

export const openGoalModal = () => {
  return new Promise((resolve) => {
    const { overlay, content } = createSheetOverlay('New Goal');
    const defaultDeadline = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

    content.innerHTML = `
      <div class="px-sheet-header">
        <h3 class="px-sheet-title">New Goal Milestone</h3>
        <button type="button" class="btn-icon-ghost sheet-close" aria-label="Close"><i class="fa-solid fa-times"></i></button>
      </div>
      <div class="form-group" style="margin-bottom: 1rem;">
        <label class="form-label">Goal Title</label>
        <input type="text" class="form-control goal-title-inp" placeholder="e.g. Launch mobile app" autocomplete="off" />
      </div>
      <div class="form-group" style="margin-bottom: 1rem;">
        <label class="form-label">Target Deadline</label>
        <div class="px-choice-grid" style="margin-bottom: 0.55rem;">
          <button type="button" class="px-choice-pill goal-date-preset" data-days="7">1 Week</button>
          <button type="button" class="px-choice-pill goal-date-preset active" data-days="30">1 Month</button>
          <button type="button" class="px-choice-pill goal-date-preset" data-days="90">3 Months</button>
        </div>
        <input type="date" class="form-control goal-date-inp" value="${defaultDeadline}" />
      </div>
      <div class="form-group" style="margin-bottom: 1.35rem;">
        <label class="form-label">Starting Progress: <strong class="goal-prog-label">0%</strong></label>
        <input type="range" min="0" max="90" step="5" value="0" class="progress-slider goal-prog-inp" style="width: 100%;" />
      </div>
      <div class="flex gap-2 justify-end">
        <button type="button" class="btn btn-secondary sheet-cancel" style="flex: 1;">Cancel</button>
        <button type="button" class="btn btn-primary sheet-submit" style="flex: 2;">Set Milestone</button>
      </div>
    `;

    const titleInp = content.querySelector('.goal-title-inp');
    const dateInp = content.querySelector('.goal-date-inp');
    const progInp = content.querySelector('.goal-prog-inp');
    const progLabel = content.querySelector('.goal-prog-label');
    setTimeout(() => titleInp.focus(), 80);

    progInp.oninput = () => { progLabel.textContent = `${progInp.value}%`; };

    content.querySelectorAll('.goal-date-preset').forEach(btn => {
      btn.onclick = () => {
        triggerHaptic('selection');
        const days = parseInt(btn.getAttribute('data-days'), 10);
        const d = new Date(Date.now() + days * 86400000);
        dateInp.value = d.toISOString().split('T')[0];
        content.querySelectorAll('.goal-date-preset').forEach(b => b.classList.toggle('active', b === btn));
      };
    });

    let resolved = false;
    const cleanup = (val) => {
      if (resolved) return;
      resolved = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 320);
      resolve(val);
    };

    const submit = () => {
      const title = titleInp.value.trim();
      const deadline = dateInp.value;
      if (!title) {
        showToast('Please enter a goal title', 'error');
        titleInp.focus();
        return;
      }
      if (!deadline || isNaN(Date.parse(deadline))) {
        showToast('Please choose a valid deadline', 'error');
        return;
      }
      triggerHaptic('success');
      cleanup({ title, deadline, progress: parseInt(progInp.value, 10) || 0 });
    };

    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(null);
      if (e.key === 'Enter' && document.activeElement === titleInp) submit();
    };
    document.addEventListener('keydown', onKey);

    overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(null); });
    content.querySelector('.sheet-close').onclick = () => cleanup(null);
    content.querySelector('.sheet-cancel').onclick = () => cleanup(null);
    content.querySelector('.sheet-submit').onclick = submit;
  });
};

export const openHabitModal = () => {
  return new Promise((resolve) => {
    const { overlay, content } = createSheetOverlay('New Habit');
    const IDEAS = ['Drink 2L Water', 'Read 20 Mins', 'Daily Workout', 'Meditate 10m', 'Zero Sugar', 'Sleep 8 Hours'];

    content.innerHTML = `
      <div class="px-sheet-header">
        <h3 class="px-sheet-title">New Daily Habit</h3>
        <button type="button" class="btn-icon-ghost sheet-close" aria-label="Close"><i class="fa-solid fa-times"></i></button>
      </div>
      <div class="form-group" style="margin-bottom: 0.9rem;">
        <label class="form-label">Habit Name</label>
        <input type="text" class="form-control habit-name-inp" placeholder="e.g. Morning run" autocomplete="off" />
      </div>
      <div class="form-group" style="margin-bottom: 1.35rem;">
        <label class="form-label">Quick Presets</label>
        <div class="px-choice-grid">
          ${IDEAS.map(idea => `<button type="button" class="px-choice-pill habit-idea" data-val="${escapeHtml(idea)}">${escapeHtml(idea)}</button>`).join('')}
        </div>
      </div>
      <div class="flex gap-2 justify-end">
        <button type="button" class="btn btn-secondary sheet-cancel" style="flex: 1;">Cancel</button>
        <button type="button" class="btn btn-primary sheet-submit" style="flex: 2;">Start Habit</button>
      </div>
    `;

    const nameInp = content.querySelector('.habit-name-inp');
    setTimeout(() => nameInp.focus(), 80);

    content.querySelectorAll('.habit-idea').forEach(btn => {
      btn.onclick = () => {
        triggerHaptic('selection');
        nameInp.value = btn.getAttribute('data-val');
        content.querySelectorAll('.habit-idea').forEach(b => b.classList.toggle('active', b === btn));
      };
    });

    let resolved = false;
    const cleanup = (val) => {
      if (resolved) return;
      resolved = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('active');
      setTimeout(() => overlay.remove(), 320);
      resolve(val);
    };

    const submit = () => {
      const name = nameInp.value.trim();
      if (!name) {
        showToast('Please enter a habit name', 'error');
        nameInp.focus();
        return;
      }
      triggerHaptic('success');
      cleanup(name);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(null);
      if (e.key === 'Enter' && document.activeElement === nameInp) submit();
    };
    document.addEventListener('keydown', onKey);

    overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(null); });
    content.querySelector('.sheet-close').onclick = () => cleanup(null);
    content.querySelector('.sheet-cancel').onclick = () => cleanup(null);
    content.querySelector('.sheet-submit').onclick = submit;
  });
};

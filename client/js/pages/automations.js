import { api } from '../api.js';
import { showToast, customConfirm, escapeHtml } from '../components/ui.js';

const TRIGGER_LABELS = {
  schedule: 'Daily Schedule',
  app_opened: 'First Open Today',
  task_completed: 'Task Completed',
  habit_checked_in: 'Habit Checked In',
  expense_added: 'Expense Logged',
  pomodoro_completed: 'Pomodoro Finished',
  goal_reached: 'Goal Reached 100%'
};

const ACTION_LABELS = {
  ADD_TASK: 'Create Task',
  ADD_NOTE: 'Create Note',
  ADD_EXPENSE: 'Log Transaction',
  START_POMODORO: 'Start Focus Timer',
  NOTIFY: 'Show Notification'
};

let automationsCache = [];

export async function triggerAutomationEvent(eventType, eventData = {}) {
  try {
    const res = await api.triggerAutomations(eventType, eventData);
    if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
      for (const { result } of res.data) {
        if (!result) continue;
        if (result.message) showToast(result.message, 'success');
        if (result.type === 'START_POMODORO') {
          await window.navigateToModule?.('pomodoro');
          window.dispatchEvent(new CustomEvent('ai_start_pomodoro', { detail: { minutes: result.minutes || 25 } }));
        } else if (result.type === 'ADD_TASK') {
          window.dispatchEvent(new CustomEvent('ai_refresh_tasks'));
          window.dispatchEvent(new CustomEvent('ai_refresh_dashboard'));
        } else if (result.type === 'ADD_NOTE') {
          window.dispatchEvent(new CustomEvent('ai_refresh_notes'));
        } else if (result.type === 'ADD_EXPENSE') {
          window.dispatchEvent(new CustomEvent('ai_refresh_expenses'));
          window.dispatchEvent(new CustomEvent('ai_refresh_dashboard'));
        }
      }
      window.dispatchEvent(new CustomEvent('ai_refresh_automations'));
    }
  } catch (_) {
    // Non-blocking background automation check
  }
}

export function startAutomationScheduler() {
  if (window._automationSchedulerStarted) return;
  window._automationSchedulerStarted = true;

  // Evaluate daily open & scheduled rules on startup
  setTimeout(() => {
    triggerAutomationEvent('app_opened');
    triggerAutomationEvent('schedule');
  }, 1500);

  // Check scheduled daily rules every 60 seconds while workspace is open
  setInterval(() => {
    triggerAutomationEvent('schedule');
  }, 60 * 1000);
}

export async function initAutomations() {
  const form = document.getElementById('automation-create-form');
  const toggleFormBtn = document.getElementById('btn-toggle-auto-form');
  const cancelBtn = document.getElementById('btn-cancel-auto-form');
  const triggerSelect = document.getElementById('auto-trigger');
  const actionSelect = document.getElementById('auto-action');
  const timeGroup = document.getElementById('auto-time-group');
  const amountGroup = document.getElementById('auto-amount-group');
  const payloadLabel = document.getElementById('auto-payload-label');
  const payloadInput = document.getElementById('auto-payload-text');

  if (!form) return;

  const syncFormFields = () => {
    const trig = triggerSelect.value;
    const act = actionSelect.value;
    timeGroup.style.display = trig === 'schedule' ? 'block' : 'none';
    amountGroup.style.display = trig === 'expense_added' ? 'block' : 'none';

    if (act === 'START_POMODORO') {
      payloadLabel.textContent = 'Focus Minutes';
      payloadInput.type = 'number';
      payloadInput.value = '25';
      payloadInput.placeholder = '25';
    } else {
      payloadLabel.textContent = act === 'NOTIFY' ? 'Notification Message' : 'Task / Note Title';
      payloadInput.type = 'text';
      if (payloadInput.value === '25') payloadInput.value = '';
      payloadInput.placeholder = act === 'NOTIFY' ? 'e.g. Time to review your budget!' : 'e.g. Review top 3 priorities';
    }
  };

  triggerSelect.onchange = syncFormFields;
  actionSelect.onchange = syncFormFields;
  syncFormFields();

  toggleFormBtn.onclick = () => {
    form.style.display = form.style.display === 'none' ? 'block' : 'none';
  };
  cancelBtn.onclick = () => {
    form.style.display = 'none';
    form.reset();
    syncFormFields();
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('auto-name').value.trim();
    const triggerType = triggerSelect.value;
    const actionType = actionSelect.value;
    const payloadVal = payloadInput.value.trim();

    if (!name || !payloadVal) {
      showToast('Please fill out all required fields', 'error');
      return;
    }

    const triggerConfig = {};
    if (triggerType === 'schedule') {
      triggerConfig.time = document.getElementById('auto-time').value || '09:00';
    } else if (triggerType === 'expense_added') {
      triggerConfig.minAmount = Number(document.getElementById('auto-min-amount').value) || 0;
    }

    const actionPayload = {};
    if (actionType === 'ADD_TASK') {
      actionPayload.title = payloadVal;
      actionPayload.priority = 'Medium';
    } else if (actionType === 'ADD_NOTE') {
      actionPayload.title = payloadVal;
      actionPayload.content = `Created automatically by "${name}".`;
    } else if (actionType === 'START_POMODORO') {
      actionPayload.minutes = Math.max(1, Math.min(180, parseInt(payloadVal, 10) || 25));
    } else {
      actionPayload.message = payloadVal;
    }

    try {
      await api.createAutomation({
        name,
        triggerType,
        triggerConfig,
        actionType,
        actionPayload
      });
      showToast('Automation created!');
      form.style.display = 'none';
      form.reset();
      syncFormFields();
      await loadAutomations();
    } catch (err) {
      showToast(err.message || 'Failed to create automation', 'error');
    }
  };

  // One-click smart templates
  const btnMorning = document.getElementById('btn-auto-template-morning');
  if (btnMorning) {
    btnMorning.onclick = async () => {
      try {
        await api.createAutomation({
          name: 'Morning Priority Check',
          triggerType: 'schedule',
          triggerConfig: { time: '09:00' },
          actionType: 'ADD_TASK',
          actionPayload: { title: 'Review top 3 priorities for today', priority: 'High' }
        });
        showToast('Morning Plan automation added!');
        await loadAutomations();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  const btnBudget = document.getElementById('btn-auto-template-budget');
  if (btnBudget) {
    btnBudget.onclick = async () => {
      try {
        await api.createAutomation({
          name: 'High Spend Guard (₹1000+)',
          triggerType: 'expense_added',
          triggerConfig: { minAmount: 1000 },
          actionType: 'ADD_TASK',
          actionPayload: { title: 'Review large expense & monthly budget', priority: 'High' }
        });
        showToast('Budget Guard automation added!');
        await loadAutomations();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  if (!window._automationsAiListenerAdded) {
    window.addEventListener('ai_refresh_automations', loadAutomations);
    window._automationsAiListenerAdded = true;
  }

  await loadAutomations();
}

export async function loadAutomations() {
  const list = document.getElementById('automations-list');
  if (!list) return;

  try {
    const res = await api.getAutomations();
    if (!res.success) return;

    automationsCache = res.data || [];
    if (automationsCache.length === 0) {
      list.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 1.5rem; color: var(--text-muted); border: 1px dashed var(--card-border); border-radius: 12px;">
          No automations yet. Click <strong>New Rule</strong>, pick a template, or tell Sage: <em>"Create an automation every day at 9am to add task Review goals"</em>.
        </div>
      `;
      return;
    }

    list.innerHTML = '';
    automationsCache.forEach(auto => {
      const card = document.createElement('div');
      card.className = 'card glass';
      card.style.padding = '1rem 1.2rem';
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.gap = '0.65rem';

      const triggerLabel = TRIGGER_LABELS[auto.triggerType] || auto.triggerType;
      const actionLabel = ACTION_LABELS[auto.actionType] || auto.actionType;
      const detailBadge = auto.triggerType === 'schedule'
        ? ` @ ${auto.triggerConfig?.time || '09:00'}`
        : (auto.triggerType === 'expense_added' && auto.triggerConfig?.minAmount > 0
          ? ` (₹${auto.triggerConfig.minAmount}+)`
          : '');

      const lastRunText = auto.lastRunAt
        ? `Last run: ${new Date(auto.lastRunAt).toLocaleString()}`
        : 'Never run yet';

      card.innerHTML = `
        <div class="flex justify-between items-start gap-2">
          <div>
            <div style="font-weight: 600; color: var(--text-main);">${escapeHtml(auto.name)}</div>
            <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.2rem;">
              <i class="fa-solid fa-bolt" style="color: var(--warning-color);"></i>
              ${escapeHtml(triggerLabel + detailBadge)} → <strong>${escapeHtml(actionLabel)}</strong>
            </div>
          </div>
          <input type="checkbox" class="auto-enable-toggle" ${auto.enabled ? 'checked' : ''} style="width: 18px; height: 18px; cursor: pointer;" title="Enable/Disable">
        </div>
        <div class="flex justify-between items-center" style="font-size: 0.78rem; color: var(--text-muted); margin-top: auto;">
          <span>${escapeHtml(lastRunText)} · ${auto.runCount || 0} runs</span>
          <div class="flex gap-1">
            <button class="btn btn-secondary btn-sm btn-run-auto" title="Run Now"><i class="fa-solid fa-play"></i> Run</button>
            <button class="btn btn-danger btn-sm btn-del-auto" title="Delete"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>
      `;

      card.querySelector('.auto-enable-toggle').onchange = async (e) => {
        try {
          await api.updateAutomation(auto._id, { enabled: e.target.checked });
          showToast(e.target.checked ? 'Automation enabled' : 'Automation paused');
        } catch (err) {
          e.target.checked = !e.target.checked;
          showToast(err.message || 'Failed to update automation', 'error');
        }
      };

      card.querySelector('.btn-run-auto').onclick = async () => {
        try {
          const runRes = await api.runAutomation(auto._id);
          if (runRes && runRes.success) {
            const result = runRes.data?.result;
            showToast(result?.message || `Executed "${auto.name}"`);
            if (result?.type === 'START_POMODORO') {
              await window.navigateToModule?.('pomodoro');
              window.dispatchEvent(new CustomEvent('ai_start_pomodoro', { detail: { minutes: result.minutes || 25 } }));
            } else {
              if (result?.type === 'ADD_TASK') window.dispatchEvent(new CustomEvent('ai_refresh_tasks'));
              else if (result?.type === 'ADD_NOTE') window.dispatchEvent(new CustomEvent('ai_refresh_notes'));
              else if (result?.type === 'ADD_EXPENSE') window.dispatchEvent(new CustomEvent('ai_refresh_expenses'));
              window.dispatchEvent(new CustomEvent('ai_refresh_dashboard'));
            }
            await loadAutomations();
          }
        } catch (err) {
          showToast(err.message || 'Failed to run automation', 'error');
        }
      };

      card.querySelector('.btn-del-auto').onclick = async () => {
        if (await customConfirm(`Delete automation "${auto.name}"?`)) {
          try {
            await api.deleteAutomation(auto._id);
            showToast('Automation deleted');
            await loadAutomations();
          } catch (err) {
            showToast(err.message || 'Failed to delete automation', 'error');
          }
        }
      };

      list.appendChild(card);
    });
  } catch (err) {
    list.innerHTML = `<div style="color: var(--danger-color);">Failed to load automations.</div>`;
  }
}

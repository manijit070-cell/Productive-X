import { api } from '../api.js';
import { showToast, customConfirm, openTaskModal, escapeHtml } from '../components/ui.js';
import { triggerAutomationEvent } from './automations.js';
import { triggerHaptic } from '../capacitor-bridge.js';

let tasksCache = [];
let activeMobileStatus = 'All';
let searchQuery = '';
let priorityFilter = 'All';

function triggerConfetti() {
  if (typeof window.confetti === 'function') {
    window.confetti({ particleCount: 50, spread: 60 });
  }
}

export async function initTasks() {
  const moduleSection = document.getElementById('module-tasks');
  const container = document.getElementById('kanban-container');

  if (moduleSection && !document.getElementById('tasks-toolbar')) {
    const toolbar = document.createElement('div');
    toolbar.id = 'tasks-toolbar';
    toolbar.innerHTML = `
      <div class="px-toolbar-strip">
        <div class="px-search-box">
          <i class="fa-solid fa-magnifying-glass"></i>
          <input type="search" id="tasks-search-input" placeholder="Search tasks..." autocomplete="off">
        </div>
        <div class="px-chip-row" id="tasks-priority-chips">
          <button type="button" class="px-filter-chip active" data-priority="All">All</button>
          <button type="button" class="px-filter-chip" data-priority="High">High</button>
          <button type="button" class="px-filter-chip" data-priority="Medium">Med</button>
          <button type="button" class="px-filter-chip" data-priority="Low">Low</button>
        </div>
      </div>
      <div class="mobile-kanban-tabs" id="mobile-kanban-tabs">
        <button type="button" class="px-filter-chip active" data-status="All">All <span class="px-chip-count" id="cnt-all">0</span></button>
        <button type="button" class="px-filter-chip" data-status="To Do">To Do <span class="px-chip-count" id="cnt-todo">0</span></button>
        <button type="button" class="px-filter-chip" data-status="In Progress">Doing <span class="px-chip-count" id="cnt-prog">0</span></button>
        <button type="button" class="px-filter-chip" data-status="Review">Review <span class="px-chip-count" id="cnt-rev">0</span></button>
        <button type="button" class="px-filter-chip" data-status="Completed">Done <span class="px-chip-count" id="cnt-done">0</span></button>
      </div>
    `;
    moduleSection.insertBefore(toolbar, container);

    document.getElementById('tasks-search-input').oninput = (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderTasks();
    };

    document.querySelectorAll('#tasks-priority-chips .px-filter-chip').forEach(chip => {
      chip.onclick = () => {
        triggerHaptic('selection');
        priorityFilter = chip.getAttribute('data-priority');
        document.querySelectorAll('#tasks-priority-chips .px-filter-chip').forEach(c => c.classList.toggle('active', c === chip));
        renderTasks();
      };
    });

    document.querySelectorAll('#mobile-kanban-tabs .px-filter-chip').forEach(chip => {
      chip.onclick = () => {
        triggerHaptic('selection');
        activeMobileStatus = chip.getAttribute('data-status');
        document.querySelectorAll('#mobile-kanban-tabs .px-filter-chip').forEach(c => c.classList.toggle('active', c === chip));
        container.setAttribute('data-mobile-status', activeMobileStatus);
      };
    });
  }

  container.setAttribute('data-mobile-status', activeMobileStatus);
  container.innerHTML = `
    <div class="kanban-column card glass" data-status="To Do">
      <h3 style="margin-bottom: 1rem; padding-bottom: 0.5rem; border-bottom: 2px solid var(--primary-color)">To Do</h3>
      <div class="kanban-items" style="min-height: 50vh" id="col-todo"></div>
    </div>
    <div class="kanban-column card glass" data-status="In Progress">
      <h3 style="margin-bottom: 1rem; padding-bottom: 0.5rem; border-bottom: 2px solid var(--warning-color)">In Progress</h3>
      <div class="kanban-items" style="min-height: 50vh" id="col-inprogress"></div>
    </div>
    <div class="kanban-column card glass" data-status="Review">
      <h3 style="margin-bottom: 1rem; padding-bottom: 0.5rem; border-bottom: 2px solid var(--accent-color)">Review</h3>
      <div class="kanban-items" style="min-height: 50vh" id="col-review"></div>
    </div>
    <div class="kanban-column card glass" data-status="Completed">
      <h3 style="margin-bottom: 1rem; padding-bottom: 0.5rem; border-bottom: 2px solid var(--success-color)">Completed</h3>
      <div class="kanban-items" style="min-height: 50vh" id="col-completed"></div>
    </div>
  `;

  await loadTasks();
  initSortable();

  document.getElementById('btn-add-task').onclick = async () => {
    const taskData = await openTaskModal();
    if (taskData) {
      api.createTask(taskData).then(() => {
        showToast('Task added');
        loadTasks();
      }).catch(err => showToast(err.message, 'error'));
    }
  };

  if (!window._tasksAiListenerAdded) {
    window.addEventListener('ai_refresh_tasks', loadTasks);
    window._tasksAiListenerAdded = true;
  }
}

async function loadTasks() {
  try {
    const res = await api.getTasks();
    if (res.success) {
      tasksCache = res.data || [];
      renderTasks();
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function renderTasks() {
  document.querySelectorAll('.kanban-items').forEach(el => { el.innerHTML = ''; });

  const filtered = tasksCache.filter(task => {
    const matchesSearch = !searchQuery || (task.title || '').toLowerCase().includes(searchQuery);
    const matchesPriority = priorityFilter === 'All' || (task.priority || 'Medium') === priorityFilter;
    return matchesSearch && matchesPriority;
  });

  const setCount = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setCount('cnt-all', filtered.length);
  setCount('cnt-todo', filtered.filter(t => t.status === 'To Do').length);
  setCount('cnt-prog', filtered.filter(t => t.status === 'In Progress').length);
  setCount('cnt-rev', filtered.filter(t => t.status === 'Review').length);
  setCount('cnt-done', filtered.filter(t => t.status === 'Completed').length);

  filtered.forEach(task => {
    const col = document.querySelector(`.kanban-column[data-status="${task.status}"] .kanban-items`);
    if (!col) return;

    const div = document.createElement('div');
    div.className = 'kanban-card glass';
    div.setAttribute('data-id', task._id);
    div.style.padding = '1rem';
    div.style.marginBottom = '1rem';
    div.style.borderRadius = '8px';
    div.style.cursor = 'grab';
    div.style.position = 'relative';

    let dateHtml = '';
    if (task.dueDate) {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const isLate = new Date(task.dueDate) < todayStart && task.status !== 'Completed';
      const color = isLate ? 'var(--danger-color)' : 'var(--warning-color)';
      dateHtml = `<span style="font-size: 0.75rem; color: ${color};"><i class="fa-regular fa-clock"></i> ${new Date(task.dueDate).toLocaleDateString()}</span>`;
    }

    const prio = task.priority || 'Medium';
    const prioClass = prio === 'High' ? 'high' : (prio === 'Low' ? 'low' : 'med');
    const prioBadge = `<span class="priority-badge ${prioClass}">${prio}</span>`;

    const statuses = ['To Do', 'In Progress', 'Review', 'Completed'];
    const currentIndex = statuses.indexOf(task.status);
    const hasPrev = currentIndex > 0;
    const hasNext = currentIndex < statuses.length - 1;
    const isDone = task.status === 'Completed';

    div.innerHTML = `
      <div class="task-card-top">
        <button type="button" class="task-complete-circle ${isDone ? 'done' : ''}" aria-label="${isDone ? 'Mark not completed' : 'Mark task complete'}">
          <i class="fa-solid fa-check"></i>
        </button>
        <div style="flex: 1; min-width: 0;">
          <div style="font-weight: 600; ${isDone ? 'text-decoration: line-through; opacity: 0.65;' : ''}" class="task-title">${escapeHtml(task.title)}</div>
          <div class="flex items-center gap-1" style="margin-top: 0.35rem; flex-wrap: wrap;">
            ${prioBadge}
            ${dateHtml}
          </div>
        </div>
      </div>
      <div class="flex justify-end items-center">
        <div class="task-actions flex gap-1">
          <button class="btn btn-secondary btn-edit-task" aria-label="Edit task" style="padding: 0.25rem 0.55rem; font-size: 0.8rem;"><i class="fa-solid fa-pen"></i></button>
          <button class="btn btn-secondary btn-move-prev mobile-only" aria-label="Move task to previous column" style="padding: 0.25rem 0.55rem; font-size: 0.8rem;${!hasPrev ? ' opacity: 0.35;' : ''}" ${!hasPrev ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
          <button class="btn btn-secondary btn-move-next mobile-only" aria-label="Move task to next column" style="padding: 0.25rem 0.55rem; font-size: 0.8rem;${!hasNext ? ' opacity: 0.35;' : ''}" ${!hasNext ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
          <button class="btn btn-secondary btn-delete" aria-label="Delete task" style="padding: 0.25rem 0.55rem; font-size: 0.8rem"><i class="fa-solid fa-trash"></i></button>
        </div>
      </div>
    `;

    div.querySelector('.task-complete-circle').onclick = async () => {
      const nextStatus = isDone ? 'To Do' : 'Completed';
      triggerHaptic(nextStatus === 'Completed' ? 'success' : 'light');
      try {
        await api.updateTask(task._id, { status: nextStatus });
        if (nextStatus === 'Completed') {
          triggerConfetti();
          triggerAutomationEvent('task_completed', { title: task.title });
          showToast('Task completed!');
        }
        await loadTasks();
      } catch (err) {
        showToast(err.message || 'Failed to update task', 'error');
      }
    };

    div.querySelector('.btn-edit-task').onclick = async () => {
      const updated = await openTaskModal(task);
      if (!updated) return;
      try {
        await api.updateTask(task._id, updated);
        if (updated.status === 'Completed' && task.status !== 'Completed') {
          triggerConfetti();
          triggerAutomationEvent('task_completed', { title: updated.title });
        }
        showToast('Task updated');
        await loadTasks();
      } catch (err) {
        showToast(err.message || 'Failed to update task', 'error');
      }
    };

    const btnPrev = div.querySelector('.btn-move-prev');
    if (btnPrev) {
      btnPrev.onclick = async () => {
        if (currentIndex > 0) {
          const newStatus = statuses[currentIndex - 1];
          try {
            await api.updateTask(task._id, { status: newStatus });
            await loadTasks();
          } catch (err) {
            showToast('Failed to update task', 'error');
          }
        }
      };
    }

    const btnNext = div.querySelector('.btn-move-next');
    if (btnNext) {
      btnNext.onclick = async () => {
        if (currentIndex < statuses.length - 1) {
          const newStatus = statuses[currentIndex + 1];
          try {
            await api.updateTask(task._id, { status: newStatus });
            if (newStatus === 'Completed') {
              triggerConfetti();
              triggerAutomationEvent('task_completed', { title: task.title });
            }
            await loadTasks();
          } catch (err) {
            showToast('Failed to update task', 'error');
          }
        }
      };
    }

    div.querySelector('.btn-delete').onclick = async () => {
      if (await customConfirm('Are you sure you want to delete this task?')) {
        div.style.display = 'none';
        api.deleteTask(task._id).then(() => {
          showToast('Task deleted');
          loadTasks();
        }).catch(() => {
          showToast('Failed to delete', 'error');
          div.style.display = 'block';
        });
      }
    };

    col.appendChild(div);
  });
}

function initSortable() {
  if (typeof window.Sortable === 'undefined') return;
  const cols = document.querySelectorAll('.kanban-items');
  cols.forEach(col => {
    new window.Sortable(col, {
      group: 'shared',
      animation: 150,
      ghostClass: 'sortable-ghost',
      disabled: window.innerWidth <= 768,
      onEnd: async function (evt) {
        const itemEl = evt.item;
        const taskId = itemEl.getAttribute('data-id');
        const newStatus = evt.to.closest('.kanban-column').getAttribute('data-status');
        const oldStatus = evt.from.closest('.kanban-column').getAttribute('data-status');

        if (newStatus !== oldStatus) {
          try {
            await api.updateTask(taskId, { status: newStatus });
            if (newStatus === 'Completed') {
              triggerConfetti();
              const titleText = itemEl.querySelector('.task-title')?.textContent || '';
              triggerAutomationEvent('task_completed', { title: titleText });
            }
          } catch (err) {
            showToast('Failed to update task status', 'error');
            evt.from.insertBefore(itemEl, evt.from.children[evt.oldIndex]);
          }
        }
      },
    });
  });
}

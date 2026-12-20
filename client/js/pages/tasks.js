import { api } from '../api.js';
import { showToast, customPrompt, customConfirm, escapeHtml } from '../components/ui.js';
import { triggerAutomationEvent } from './automations.js';

function triggerConfetti() {
  if (typeof window.confetti === 'function') {
    window.confetti({ particleCount: 50, spread: 60 });
  }
}

export async function initTasks() {
  const container = document.getElementById('kanban-container');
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
    const title = await customPrompt('Enter task title:');
    if (title && title.trim()) {
      api.createTask({ title: title.trim(), status: 'To Do' }).then(() => {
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
      document.querySelectorAll('.kanban-items').forEach(el => { el.innerHTML = ''; });

      res.data.forEach(task => {
        const col = document.querySelector(`.kanban-column[data-status="${task.status}"] .kanban-items`);
        if (col) {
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

          const statuses = ['To Do', 'In Progress', 'Review', 'Completed'];
          const currentIndex = statuses.indexOf(task.status);
          const hasPrev = currentIndex > 0;
          const hasNext = currentIndex < statuses.length - 1;

          div.innerHTML = `
            <div style="font-weight: 500; margin-bottom: 0.5rem;" class="task-title">${escapeHtml(task.title)}</div>
            <div class="flex justify-between items-center">
              ${dateHtml}
              <div class="task-actions flex gap-1">
                <button class="btn btn-secondary btn-move-prev mobile-only" aria-label="Move task to previous column" style="padding: 0.25rem 0.55rem; font-size: 0.8rem;${!hasPrev ? ' opacity: 0.35;' : ''}" ${!hasPrev ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                <button class="btn btn-secondary btn-move-next mobile-only" aria-label="Move task to next column" style="padding: 0.25rem 0.55rem; font-size: 0.8rem;${!hasNext ? ' opacity: 0.35;' : ''}" ${!hasNext ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                <button class="btn btn-secondary btn-delete" aria-label="Delete task" style="padding: 0.25rem 0.55rem; font-size: 0.8rem"><i class="fa-solid fa-trash"></i></button>
              </div>
            </div>
          `;

          const btnPrev = div.querySelector('.btn-move-prev');
          if (btnPrev) {
            btnPrev.onclick = async () => {
              const currentStatus = div.closest('.kanban-column').getAttribute('data-status');
              const idx = statuses.indexOf(currentStatus);
              if (idx > 0) {
                const newStatus = statuses[idx - 1];
                const targetCol = document.querySelector(`.kanban-column[data-status="${newStatus}"] .kanban-items`);
                if (targetCol) {
                  targetCol.appendChild(div);
                  btnPrev.disabled = (idx - 1) === 0;
                  btnPrev.style.opacity = (idx - 1) === 0 ? '0.3' : '1';
                  const nextBtn = div.querySelector('.btn-move-next');
                  if (nextBtn) { nextBtn.disabled = false; nextBtn.style.opacity = '1'; }
                }
                try {
                  await api.updateTask(task._id, { status: newStatus });
                } catch (err) {
                  showToast('Failed to update task', 'error');
                  loadTasks();
                }
              }
            };
          }

          const btnNext = div.querySelector('.btn-move-next');
          if (btnNext) {
            btnNext.onclick = async () => {
              const currentStatus = div.closest('.kanban-column').getAttribute('data-status');
              const idx = statuses.indexOf(currentStatus);
              if (idx < statuses.length - 1) {
                const newStatus = statuses[idx + 1];
                const targetCol = document.querySelector(`.kanban-column[data-status="${newStatus}"] .kanban-items`);
                if (targetCol) {
                  targetCol.appendChild(div);
                  btnNext.disabled = (idx + 1) === statuses.length - 1;
                  btnNext.style.opacity = (idx + 1) === statuses.length - 1 ? '0.3' : '1';
                  const prevBtn = div.querySelector('.btn-move-prev');
                  if (prevBtn) { prevBtn.disabled = false; prevBtn.style.opacity = '1'; }
                }
                try {
                  await api.updateTask(task._id, { status: newStatus });
                  if (newStatus === 'Completed') {
                    triggerConfetti();
                    triggerAutomationEvent('task_completed', { title: task.title });
                  }
                } catch (err) {
                  showToast('Failed to update task', 'error');
                  loadTasks();
                }
              }
            };
          }

          // Inline edit on double click
          div.querySelector('.task-title').ondblclick = (e) => {
            const oldTitle = e.target.innerText;
            const input = document.createElement('input');
            input.type = 'text';
            input.value = oldTitle;
            input.className = 'form-control';
            input.style.padding = '0.35rem 0.5rem';
            input.style.marginBottom = '0.5rem';
            let cancelled = false;

            input.onblur = async () => {
              const newTitle = cancelled ? oldTitle : input.value.trim();
              e.target.innerText = newTitle || oldTitle;
              e.target.style.display = 'block';
              input.remove();
              if (!cancelled && newTitle && newTitle !== oldTitle) {
                try {
                  await api.updateTask(task._id, { title: newTitle });
                } catch (err) {
                  e.target.innerText = oldTitle;
                  showToast(err.message || 'Failed to rename task', 'error');
                }
              }
            };

            input.onkeydown = (ev) => {
              if (ev.key === 'Enter') input.blur();
              if (ev.key === 'Escape') {
                cancelled = true;
                input.blur();
              }
            };

            e.target.style.display = 'none';
            e.target.parentNode.insertBefore(input, e.target);
            input.focus();
          };

          div.querySelector('.btn-delete').onclick = async () => {
            if (await customConfirm('Are you sure you want to delete this task?')) {
              div.style.display = 'none';
              api.deleteTask(task._id).then(() => {
                showToast('Task deleted');
                div.remove();
              }).catch(() => {
                showToast('Failed to delete', 'error');
                div.style.display = 'block';
              });
            }
          };

          col.appendChild(div);
        }
      });
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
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

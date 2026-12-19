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

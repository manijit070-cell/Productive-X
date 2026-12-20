import { api } from '../api.js';
import { showToast, customConfirm } from '../components/ui.js';

let masonryInstance = null;
let masonryTimer = null;
const colors = ['#1E293B', '#1D4ED8', '#047857', '#B45309', '#B91C1C', '#6D28D9'];
const LEGACY_COLOR_MAP = {
  '#3B82F6': '#1D4ED8',
  '#10B981': '#047857',
  '#F59E0B': '#B45309',
  '#EF4444': '#B91C1C',
  '#8B5CF6': '#6D28D9'
};

function layoutNotesGrid() {
  const notesSection = document.getElementById('module-notes');
  const grid = document.getElementById('notes-grid');
  if (!grid || !notesSection?.classList.contains('active')) return;

  if (masonryInstance) {
    masonryInstance.destroy();
    masonryInstance = null;
  }

  document.querySelectorAll('.note-content').forEach(txt => {
    txt.style.height = 'auto';
    txt.style.height = Math.max(100, txt.scrollHeight) + 'px';
  });

  if (typeof window.Masonry === 'function' && grid.querySelector('.note-item')) {
    const isNarrow = window.innerWidth <= 480;
    masonryInstance = new window.Masonry(grid, {
      itemSelector: '.note-item',
      columnWidth: isNarrow ? '.note-item' : 320,
      fitWidth: !isNarrow
    });
    masonryInstance.layout();
  }
}

export async function initNotes() {
  const container = document.getElementById('module-notes');
  container.innerHTML = `
    <div class="flex justify-between items-center" style="margin-bottom: 2rem;">
      <h2>Notes</h2>
      <button class="btn btn-primary" id="btn-add-note"><i class="fa-solid fa-plus"></i> New Note</button>
    </div>
    <div id="notes-grid" style="width: 100%;"></div>
  `;

  await loadNotes();

  document.getElementById('btn-add-note').onclick = async () => {
    try {
      await api.createNote({ title: 'New Note', content: 'Start typing...', colorLabel: '#1E293B' });
      showToast('Note created');
      await loadNotes();
    } catch (err) {
      showToast(err.message || 'Failed to create note', 'error');
    }
  };

  if (!window._notesAiListenerAdded) {
    window.addEventListener('ai_refresh_notes', loadNotes);
    window.addEventListener('notes_visible', layoutNotesGrid);
    window._notesAiListenerAdded = true;
  }
}

async function loadNotes() {
  try {
    const res = await api.getNotes();
    if (res.success) {
      const grid = document.getElementById('notes-grid');
      if (masonryInstance) {
        masonryInstance.destroy();
        masonryInstance = null;
      }
      grid.innerHTML = '';

      if (res.data.length === 0) {
        grid.innerHTML = `
          <div class="card glass empty-state-card" style="width: 100%;">
            <div class="dash-empty-state" style="padding: 2.5rem 1rem;">
              <i class="fa-solid fa-note-sticky"></i>
              <p>No notes yet. Click <strong>New Note</strong> to capture ideas quickly.</p>
            </div>
          </div>
        `;
        return;
      }

      res.data.forEach(note => {
        const div = document.createElement('div');
        div.className = 'note-item';
        const rawBg = note.colorLabel || '#1E293B';
        div.style.backgroundColor = LEGACY_COLOR_MAP[rawBg] || rawBg;

        const colorOptionsHtml = colors
          .map(c => `<button type="button" class="color-dot" data-color="${c}" aria-label="Change note color" style="background:${c};"></button>`)
          .join('');

        div.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 0.85rem; gap: 0.5rem;">
            <input type="text" class="note-title" aria-label="Note title">
            <button type="button" class="note-icon-btn btn-pin ${note.isPinned ? 'is-pinned' : ''}" aria-label="${note.isPinned ? 'Unpin note' : 'Pin note'}">
              <i class="fa-solid fa-thumbtack"></i>
            </button>
          </div>
          <textarea class="note-content" aria-label="Note content"></textarea>
          <div class="note-footer">
            <div class="color-picker flex gap-1">
              ${colorOptionsHtml}
            </div>
            <button type="button" class="note-icon-btn btn-delete" aria-label="Delete note">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        `;

        // Set values safely via DOM properties to prevent HTML/attribute XSS
        const titleInput = div.querySelector('.note-title');
        const contentInput = div.querySelector('.note-content');
        titleInput.value = note.title || '';
        contentInput.value = note.content || '';

        let typingTimer;
        const saveNote = () => {
          clearTimeout(typingTimer);
          typingTimer = setTimeout(async () => {
            const newTitle = titleInput.value.trim() || 'Untitled';
            const newContent = contentInput.value.trim() || ' ';
            try {
              await api.updateNote(note._id, { title: newTitle, content: newContent });
            } catch (err) {
              showToast(err.message || 'Failed to save note', 'error');
            }
          }, 800);
        };

        titleInput.oninput = saveNote;
        contentInput.oninput = () => {
          contentInput.style.height = 'auto';
          contentInput.style.height = contentInput.scrollHeight + 'px';
          saveNote();
          if (masonryInstance) masonryInstance.layout();
        };

        div.querySelector('.btn-pin').onclick = async () => {
          clearTimeout(typingTimer);
          const newTitle = titleInput.value.trim() || 'Untitled';
          const newContent = contentInput.value.trim() || ' ';
          try {
            await api.updateNote(note._id, {
              title: newTitle,
              content: newContent,
              isPinned: !note.isPinned
            });
            await loadNotes();
          } catch (err) {
            showToast(err.message || 'Failed to pin note', 'error');
          }
        };

        div.querySelector('.btn-delete').onclick = async () => {
          if (await customConfirm('Are you sure you want to delete this note?')) {
            clearTimeout(typingTimer);
            try {
              await api.deleteNote(note._id);
              showToast('Note deleted');
              await loadNotes();
            } catch (err) {
              showToast(err.message || 'Failed to delete note', 'error');
            }
          }
        };

        div.querySelectorAll('.color-dot').forEach(dot => {
          dot.onclick = async () => {
            const c = dot.getAttribute('data-color');
            try {
              await api.updateNote(note._id, { colorLabel: c });
              div.style.backgroundColor = c;
            } catch (err) {
              showToast(err.message || 'Failed to update color', 'error');
            }
          };
        });

        grid.appendChild(div);
      });

      clearTimeout(masonryTimer);
      masonryTimer = setTimeout(layoutNotesGrid, 100);
    } else {
      showToast(res.message || 'Failed to load notes', 'error');
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

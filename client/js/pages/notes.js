import { api } from '../api.js';
import { showToast, customConfirm } from '../components/ui.js';

let masonryInstance = null;
const colors = ['#1E293B', '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];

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

      res.data.forEach(note => {
        const div = document.createElement('div');
        div.className = 'note-item';
        div.style.width = '300px';
        div.style.margin = '10px';
        div.style.backgroundColor = note.colorLabel || '#1E293B';
        div.style.borderRadius = '12px';
        div.style.padding = '1.5rem';
        div.style.border = '1px solid var(--card-border)';
        div.style.position = 'relative';
        div.style.transition = 'transform 0.2s';
        div.style.color = '#f8fafc';

        const colorOptionsHtml = colors
          .map(c => `<div class="color-dot" data-color="${c}" style="width:15px;height:15px;border-radius:50%;background:${c};cursor:pointer;border:1px solid #fff"></div>`)
          .join('');

        div.innerHTML = `
          <div style="display:flex; justify-content:space-between; margin-bottom: 1rem;">
            <input type="text" class="note-title" style="background:transparent; border:none; color:#ffffff; font-size:1.1rem; font-weight:600; width:80%; outline:none;">
            <i class="fa-solid fa-thumbtack btn-pin" style="color: ${note.isPinned ? '#fbbf24' : 'rgba(255,255,255,0.65)'}; cursor:pointer;"></i>
          </div>
          <textarea class="note-content" style="background:transparent; border:none; color:rgba(255,255,255,0.92); width:100%; min-height:100px; resize:none; outline:none; font-family:inherit;"></textarea>
          <div style="display:flex; justify-content:space-between; margin-top:1rem; align-items:center;">
            <div class="color-picker flex gap-1" style="opacity:0; transition:0.2s;">
              ${colorOptionsHtml}
            </div>
            <i class="fa-solid fa-trash btn-delete" style="cursor:pointer; color:rgba(255,255,255,0.8)"></i>
          </div>
        `;

        // Set values safely via DOM properties to prevent HTML/attribute XSS
        const titleInput = div.querySelector('.note-title');
        const contentInput = div.querySelector('.note-content');
        titleInput.value = note.title || '';
        contentInput.value = note.content || '';

        div.onmouseenter = () => { div.querySelector('.color-picker').style.opacity = '1'; };
        div.onmouseleave = () => { div.querySelector('.color-picker').style.opacity = '0'; };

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
          try {
            await api.updateNote(note._id, { isPinned: !note.isPinned });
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

      if (typeof window.Masonry === 'function') {
        setTimeout(() => {
          masonryInstance = new window.Masonry(grid, {
            itemSelector: '.note-item',
            columnWidth: 320,
            fitWidth: true
          });

          document.querySelectorAll('.note-content').forEach(txt => {
            txt.style.height = txt.scrollHeight + 'px';
          });
          masonryInstance.layout();
        }, 100);
      }
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

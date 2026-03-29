'use strict';

// ── Storage ─────────────────────────────────────────────────────────────────

const STORAGE_KEY = 'noter_notes';

function loadNotes() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
  catch { return []; }
}

function saveNotes(notes) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
}

// ── Note helpers ─────────────────────────────────────────────────────────────

function createNote(title, content) {
  return {
    id: Date.now().toString(),
    title: title.trim() || 'Untitled',
    content: content.trim(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function updateNote(note, title, content) {
  note.title   = title.trim() || 'Untitled';
  note.content = content.trim();
  note.updatedAt = new Date().toISOString();
}

// ── Date formatting ──────────────────────────────────────────────────────────

function formatDate(iso) {
  const d   = new Date(iso);
  const now = new Date();
  const diffMs  = now - d;
  const diffMin = Math.floor(diffMs / 60000);
  const diffH   = Math.floor(diffMs / 3600000);
  const diffD   = Math.floor(diffMs / 86400000);

  if (diffMin < 1)  return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffH   < 24) return `${diffH}h ago`;
  if (diffD   < 7)  return `${diffD}d ago`;

  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}

function formatDateLong(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ── App state ────────────────────────────────────────────────────────────────

let notes       = loadNotes();
let activeId    = null;
let saveTimer   = null;
let pendingDeleteId = null;

// ── DOM refs ─────────────────────────────────────────────────────────────────

const sidebar       = document.getElementById('sidebar');
const notesList     = document.getElementById('notesList');
const searchInput   = document.getElementById('searchInput');
const searchClear   = document.getElementById('searchClear');
const noteCount     = document.getElementById('noteCount');

const editorPanel   = document.getElementById('editorPanel');
const emptyState    = document.getElementById('emptyState');
const noteEditor    = document.getElementById('noteEditor');

const noteTitle     = document.getElementById('noteTitle');
const noteContent   = document.getElementById('noteContent');
const noteMeta      = document.getElementById('noteMeta');
const saveStatus    = document.getElementById('saveStatus');
const btnDelete     = document.getElementById('btnDelete');
const btnBack       = document.getElementById('btnBack');

const modalOverlay  = document.getElementById('modalOverlay');
const modalMsg      = document.getElementById('modalMsg');
const modalConfirm  = document.getElementById('modalConfirm');
const modalCancel   = document.getElementById('modalCancel');

// ── Render ───────────────────────────────────────────────────────────────────

function getFilteredNotes() {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) return notes;
  return notes.filter(n =>
    n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
  );
}

function renderList() {
  const filtered = getFilteredNotes();
  notesList.innerHTML = '';

  if (filtered.length === 0) {
    const msg = searchInput.value.trim()
      ? `No notes match "<strong>${escHtml(searchInput.value.trim())}</strong>"`
      : 'No notes yet — create one!';
    notesList.innerHTML = `<div class="no-results">${msg}</div>`;
    noteCount.textContent = '0 notes';
    return;
  }

  filtered.forEach(note => {
    const preview = note.content.split('\n').find(l => l.trim()) || '';
    const item = document.createElement('div');
    item.className = 'note-item' + (note.id === activeId ? ' active' : '');
    item.dataset.id = note.id;
    item.innerHTML = `
      <div class="note-item-body">
        <div class="note-item-title">${escHtml(note.title)}</div>
        <div class="note-item-preview">${escHtml(preview) || '<em>No content</em>'}</div>
      </div>
      <div class="note-item-date">${formatDate(note.updatedAt)}</div>
      <button class="note-item-del" data-id="${note.id}" title="Delete">&times;</button>`;

    item.addEventListener('click', e => {
      if (e.target.classList.contains('note-item-del')) return;
      openNote(note.id);
    });
    item.querySelector('.note-item-del').addEventListener('click', e => {
      e.stopPropagation();
      confirmDelete(note.id);
    });

    notesList.appendChild(item);
  });

  const total = notes.length;
  const shown = filtered.length;
  noteCount.textContent = total === shown
    ? `${total} note${total !== 1 ? 's' : ''}`
    : `Showing ${shown} of ${total} note${total !== 1 ? 's' : ''}`;
}

function openNote(id) {
  flushSave();
  activeId = id;
  const note = notes.find(n => n.id === id);
  if (!note) return;

  emptyState.classList.add('hidden');
  noteEditor.classList.remove('hidden');

  noteTitle.value   = note.title;
  noteContent.value = note.content;
  updateMeta(note);
  setSaveStatus('');

  // mobile: hide sidebar, show editor
  sidebar.classList.remove('hidden-mobile');
  editorPanel.classList.remove('hidden-mobile');
  if (window.innerWidth <= 640) {
    sidebar.classList.add('hidden-mobile');
  }

  renderList();
  noteContent.focus();
}

function updateMeta(note) {
  const created = `Created ${formatDateLong(note.createdAt)}`;
  const updated = note.updatedAt !== note.createdAt
    ? ` · Updated ${formatDate(note.updatedAt)}` : '';
  noteMeta.textContent = created + updated;
}

function setSaveStatus(status) {
  saveStatus.textContent = status === 'saving' ? 'Saving…'
    : status === 'saved' ? 'Saved'
    : '';
  saveStatus.className = 'save-status' + (status ? ' ' + status : '');
  if (status === 'saved') setTimeout(() => { if (saveStatus.textContent === 'Saved') setSaveStatus(''); }, 1800);
}

// ── Auto-save ────────────────────────────────────────────────────────────────

function scheduleSave() {
  setSaveStatus('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 600);
}

function flushSave() {
  clearTimeout(saveTimer);
  if (!activeId) return;
  const note = notes.find(n => n.id === activeId);
  if (!note) return;
  updateNote(note, noteTitle.value, noteContent.value);
  saveNotes(notes);
  updateMeta(note);
  setSaveStatus('saved');
  renderList();
}

// ── Create ───────────────────────────────────────────────────────────────────

function createNewNote() {
  flushSave();
  const note = createNote('', '');
  notes.unshift(note);
  saveNotes(notes);
  openNote(note.id);
  noteTitle.select();
}

// ── Delete ───────────────────────────────────────────────────────────────────

function confirmDelete(id) {
  const note = notes.find(n => n.id === id);
  if (!note) return;
  pendingDeleteId = id;
  modalMsg.textContent = `"${note.title}" will be permanently deleted.`;
  modalOverlay.classList.remove('hidden');
}

function doDelete() {
  if (!pendingDeleteId) return;
  notes = notes.filter(n => n.id !== pendingDeleteId);
  saveNotes(notes);

  if (activeId === pendingDeleteId) {
    activeId = null;
    noteEditor.classList.add('hidden');
    emptyState.classList.remove('hidden');
    // mobile: show sidebar again
    sidebar.classList.remove('hidden-mobile');
  }

  pendingDeleteId = null;
  modalOverlay.classList.add('hidden');
  renderList();
}

// ── Search ───────────────────────────────────────────────────────────────────

searchInput.addEventListener('input', () => {
  searchClear.classList.toggle('visible', searchInput.value.length > 0);
  renderList();
});

searchClear.addEventListener('click', () => {
  searchInput.value = '';
  searchClear.classList.remove('visible');
  searchInput.focus();
  renderList();
});

// ── Events ───────────────────────────────────────────────────────────────────

document.getElementById('btnNew').addEventListener('click', createNewNote);
document.getElementById('btnNewEmpty').addEventListener('click', createNewNote);

noteTitle.addEventListener('input', scheduleSave);
noteContent.addEventListener('input', scheduleSave);

btnDelete.addEventListener('click', () => { if (activeId) confirmDelete(activeId); });

btnBack.addEventListener('click', () => {
  flushSave();
  sidebar.classList.remove('hidden-mobile');
  editorPanel.classList.add('hidden-mobile');
});

modalConfirm.addEventListener('click', doDelete);
modalCancel.addEventListener('click', () => {
  pendingDeleteId = null;
  modalOverlay.classList.add('hidden');
});
modalOverlay.addEventListener('click', e => {
  if (e.target === modalOverlay) {
    pendingDeleteId = null;
    modalOverlay.classList.add('hidden');
  }
});

// ── Keyboard shortcuts ───────────────────────────────────────────────────────

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'n') { e.preventDefault(); createNewNote(); }
  if (e.key === 'Escape' && !modalOverlay.classList.contains('hidden')) {
    pendingDeleteId = null; modalOverlay.classList.add('hidden');
  }
});

// ── Helpers ──────────────────────────────────────────────────────────────────

function escHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Init ─────────────────────────────────────────────────────────────────────

renderList();

/* ── IndexedDB Storage ─────────────────────────────────────────────────── */
const DB_NAME = 'ReverieDB';
const DB_VERSION = 1;

let db = null;

function initDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const dbInstance = e.target.result;
      if (!dbInstance.objectStoreNames.contains('books')) {
        dbInstance.createObjectStore('books', { keyPath: 'id' });
      }
      if (!dbInstance.objectStoreNames.contains('pdfBlobs')) {
        dbInstance.createObjectStore('pdfBlobs', { keyPath: 'id' });
      }
    };
    req.onsuccess = (e) => {
      db = e.target.result;
      resolve(db);
    };
    req.onerror = (e) => reject(e.target.error);
  });
}

function getAllBooksDB() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readonly');
    const store = tx.objectStore('books');
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = (e) => reject(e.target.error);
  });
}

function saveBookDB(book) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    const store = tx.objectStore('books');
    const req = store.put(book);
    req.onsuccess = () => resolve(book);
    req.onerror = (e) => reject(e.target.error);
  });
}

function deleteBookDB(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['books', 'pdfBlobs'], 'readwrite');
    tx.objectStore('books').delete(id);
    tx.objectStore('pdfBlobs').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e.target.error);
  });
}

function savePdfBlobDB(id, blob) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('pdfBlobs', 'readwrite');
    const store = tx.objectStore('pdfBlobs');
    const req = store.put({ id, blob });
    req.onsuccess = () => resolve();
    req.onerror = (e) => reject(e.target.error);
  });
}

function getPdfBlobDB(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('pdfBlobs', 'readonly');
    const store = tx.objectStore('pdfBlobs');
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result?.blob || null);
    req.onerror = (e) => reject(e.target.error);
  });
}

/* ── Initial Mock Data if DB is empty ─────────────────────────────────── */
const SEED_BOOKS = [
  {
    id: '1720000000001',
    title: 'The Little Prince',
    author: 'Antoine de Saint-Exupéry',
    coverUrl: 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=400',
    status: 'CurrentlyReading',
    totalPages: 96,
    lastPageRead: 14,
    createdAt: Date.now() - 10000,
  },
  {
    id: '1720000000002',
    title: 'If We Ever Meet Again',
    author: 'Ana Huang',
    coverUrl: 'https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&q=80&w=400',
    status: 'WantToRead',
    totalPages: 248,
    lastPageRead: 0,
    createdAt: Date.now() - 5000,
  },
];

/* ── Application State ────────────────────────────────────────────────── */
let books = [];
let activeTab = 'all';
let searchQuery = '';
let editingBookId = null;

// Reader State
let activeBook = null;
let activePdfDoc = null;
let currentReaderPage = 1;
let totalReaderPages = 0;
let isFlipping = false;
let flipTimer = null;

/* ── DOM References ────────────────────────────────────────────────────── */
const bookGrid = document.getElementById('book-grid');
const searchInput = document.getElementById('search-input');
const tabButtons = document.querySelectorAll('.tab-btn');

// Counts
const countAll = document.getElementById('count-all');
const countReading = document.getElementById('count-reading');
const countWant = document.getElementById('count-want');
const countFinished = document.getElementById('count-finished');

// Book Modal
const openAddModalBtn = document.getElementById('open-add-modal-btn');
const bookModal = document.getElementById('book-modal');
const closeModalBtn = document.getElementById('close-modal-btn');
const cancelModalBtn = document.getElementById('cancel-modal-btn');
const bookForm = document.getElementById('book-form');
const modalTitle = document.getElementById('modal-title');
const bookIdInput = document.getElementById('book-id-input');
const titleInput = document.getElementById('title-input');
const authorInput = document.getElementById('author-input');
const coverUrlInput = document.getElementById('cover-url-input');
const statusSelect = document.getElementById('status-select');

// Reader Overlay
const readerOverlay = document.getElementById('reader-overlay');
const closeReaderBtn = document.getElementById('close-reader-btn');
const fullscreenBtn = document.getElementById('fullscreen-btn');
const exitFullscreenBtn = document.getElementById('exit-fullscreen-btn');
const fsIconEnter = document.getElementById('fs-icon-enter');
const fsIconExit = document.getElementById('fs-icon-exit');
const readerBookTitle = document.getElementById('reader-book-title');
const readerBookAuthor = document.getElementById('reader-book-author');
const readerRingFill = document.getElementById('reader-ring-fill');
const readerRingPct = document.getElementById('reader-ring-pct');
const readerTopBar = document.getElementById('reader-top-bar');

const readerLoading = document.getElementById('reader-loading');
const readerStage = document.getElementById('reader-stage');
const pageCard = document.getElementById('page-card');
const readerCanvas = document.getElementById('reader-canvas');

const prevPageBtn = document.getElementById('prev-page-btn');
const nextPageBtn = document.getElementById('next-page-btn');
const pageCounterBtn = document.getElementById('page-counter-btn');
const currentPageNum = document.getElementById('current-page-num');
const totalPageNum = document.getElementById('total-page-num');

// Jump Modal
const jumpModal = document.getElementById('jump-modal');
const jumpPageInput = document.getElementById('jump-page-input');
const confirmJumpBtn = document.getElementById('confirm-jump-btn');

/* ── App Initialization ───────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await initDB();
    books = await getAllBooksDB();

    // Seed data if empty
    if (books.length === 0) {
      for (const b of SEED_BOOKS) {
        await saveBookDB(b);
      }
      books = await getAllBooksDB();
    }

    renderApp();
    setupEventListeners();
    setupPWA();
  } catch (err) {
    console.error('Database initialization failed:', err);
  }
});

/* ── Render Dashboard Grid & Tabs ─────────────────────────────────────── */
function renderApp() {
  // Update Tab Counts
  const counts = {
    all: books.length,
    CurrentlyReading: books.filter((b) => b.status === 'CurrentlyReading').length,
    WantToRead: books.filter((b) => b.status === 'WantToRead').length,
    Finished: books.filter((b) => b.status === 'Finished').length,
  };
  countAll.textContent = counts.all;
  countReading.textContent = counts.CurrentlyReading;
  countWant.textContent = counts.WantToRead;
  countFinished.textContent = counts.Finished;

  // Filter books
  const filtered = books.filter((b) => {
    const matchesTab = activeTab === 'all' || b.status === activeTab;
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q);
    return matchesTab && matchesSearch;
  });

  if (filtered.length === 0) {
    bookGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 4rem 1rem;">
        <span style="font-size: 3rem;">📚</span>
        <h3 class="font-cursive text-2xl text-accent" style="margin-top: 0.5rem;">No books found</h3>
        <p class="text-lm-muted" style="font-size: 0.875rem;">Add a book or try a different search filter.</p>
      </div>
    `;
    return;
  }

  bookGrid.innerHTML = filtered.map((b) => createBookCardHTML(b)).join('');
  attachCardEvents();
}

function createBookCardHTML(b) {
  const fallbackCover = `https://placehold.co/200x280/6B46C1/FFFFFF?text=${encodeURIComponent(b.title.slice(0, 2))}`;
  const coverUrl = b.coverUrl || fallbackCover;

  const total = b.totalPages || 0;
  const read = b.lastPageRead || 0;
  const pct = total > 0 ? Math.min(100, Math.round((read / total) * 100)) : 0;
  const isFinished = pct === 100;
  const hasPdf = Boolean(b.hasPdf || total > 0);

  const statusLabels = { WantToRead: 'Want to Read', CurrentlyReading: 'Reading', Finished: 'Finished' };
  const statusClasses = { WantToRead: 'badge-want', CurrentlyReading: 'badge-reading', Finished: 'badge-finished' };

  // Ring offset calculation (circ = 131.9)
  const circ = 131.9;
  const offset = circ - (pct / 100) * circ;

  return `
    <article class="card" data-id="${b.id}">
      <div class="cover-box">
        <img class="cover-img" src="${coverUrl}" alt="${b.title}" onerror="this.src='${fallbackCover}'" />
        <span class="status-badge ${statusClasses[b.status]}">${statusLabels[b.status]}</span>
        ${read > 0 && total > 0 && pct < 100 ? `<div class="cover-progress-bar"><div class="cover-progress-fill" style="width:${pct}%"></div></div>` : ''}
      </div>

      <div class="card-body">
        <div>
          <h2 class="card-title text-lm-text">${escapeHTML(b.title)}</h2>
          <p class="card-author">${escapeHTML(b.author)}</p>
        </div>

        ${hasPdf ? `
          <div class="progress-block">
            <div class="ring-wrapper">
              <svg width="48" height="48" style="transform: rotate(-90deg);">
                <circle cx="24" cy="24" r="21" fill="none" stroke="#E9E0F5" stroke-width="4"/>
                <circle cx="24" cy="24" r="21" fill="none" stroke="${isFinished ? '#16a34a' : '#6B46C1'}" stroke-width="4"
                        stroke-dasharray="${circ}" stroke-dashoffset="${offset}" stroke-linecap="round" style="transition: stroke-dashoffset 0.8s ease;"/>
              </svg>
              <div class="ring-text ${isFinished ? 'finished' : ''}">${isFinished ? '✓' : `${pct}%`}</div>
            </div>
            <div class="progress-info">
              <p class="progress-status-text">${isFinished ? 'Finished! 🎉' : read === 0 ? 'Not started' : `Page ${read}`}</p>
              <p class="progress-page-text">${read} <span style="color:#D4BFEB">/</span> ${total || '?'} pages</p>
              ${total > 0 ? `<div class="mini-track"><div class="mini-fill" style="width:${pct}%"></div></div>` : ''}
            </div>
          </div>
        ` : ''}

        <div class="card-actions-wrapper">
          <!-- Row 1: Upload & Read side-by-side -->
          <div class="action-row-1">
            <input type="file" accept="application/pdf" class="hidden pdf-file-input" data-id="${b.id}" />
            <button class="btn btn-ghost upload-btn" data-id="${b.id}">
              <svg class="icon-sm" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM6.293 6.707a1 1 0 010-1.414l3-3a1 1 0 011.414 0l3 3a1 1 0 01-1.414 1.414L11 5.414V13a1 1 0 11-2 0V5.414L7.707 6.707a1 1 0 01-1.414 0z" clip-rule="evenodd"/>
              </svg>
              ${hasPdf ? 'Replace' : 'Upload PDF'}
            </button>
            ${hasPdf ? `
              <button class="btn btn-primary read-btn" data-id="${b.id}">
                📖 Read
              </button>
            ` : ''}
          </div>

          <!-- Row 2: Edit & Delete on Bottom Left Corner -->
          <div class="action-row-2">
            <button class="icon-btn edit-btn" data-id="${b.id}" title="Edit book">
              <svg class="icon-sm" viewBox="0 0 20 20" fill="currentColor">
                <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z"/>
              </svg>
            </button>
            <button class="icon-btn danger delete-btn" data-id="${b.id}" title="Delete book">
              <svg class="icon-sm" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    </article>
  `;
}

function attachCardEvents() {
  // Upload button click
  document.querySelectorAll('.upload-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const input = document.querySelector(`.pdf-file-input[data-id="${id}"]`);
      if (input) input.click();
    });
  });

  // PDF File Input change
  document.querySelectorAll('.pdf-file-input').forEach((input) => {
    input.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file || file.type !== 'application/pdf') {
        alert('Please select a valid PDF file.');
        return;
      }
      const id = input.dataset.id;
      await handlePdfUpload(id, file);
    });
  });

  // Read button
  document.querySelectorAll('.read-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const book = books.find((b) => b.id === id);
      if (book) openPdfReader(book);
    });
  });

  // Edit button
  document.querySelectorAll('.edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const book = books.find((b) => b.id === id);
      if (book) openEditModal(book);
    });
  });

  // Delete button
  document.querySelectorAll('.delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      if (confirm('Delete this book from your sanctuary?')) {
        await deleteBookDB(id);
        books = books.filter((b) => b.id !== id);
        renderApp();
      }
    });
  });
}

/* ── PDF Upload & Counting ────────────────────────────────────────────── */
async function handlePdfUpload(id, file) {
  try {
    await savePdfBlobDB(id, file);
    const arrayBuffer = await file.arrayBuffer();
    const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    const bookIndex = books.findIndex((b) => b.id === id);
    if (bookIndex !== -1) {
      books[bookIndex].totalPages = pdfDoc.numPages;
      books[bookIndex].hasPdf = true;
      if (!books[bookIndex].lastPageRead) books[bookIndex].lastPageRead = 0;
      await saveBookDB(books[bookIndex]);
    }
    renderApp();
  } catch (err) {
    console.error('Failed to parse PDF:', err);
    alert('Could not read PDF page count. Please try another file.');
  }
}

/* ── Global Event Listeners ───────────────────────────────────────────── */
function setupEventListeners() {
  // Search
  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderApp();
  });

  // Tabs
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      renderApp();
    });
  });

  // Modal events
  openAddModalBtn.addEventListener('click', () => openAddModal());
  closeModalBtn.addEventListener('click', () => closeModal());
  cancelModalBtn.addEventListener('click', () => closeModal());
  bookForm.addEventListener('submit', handleFormSubmit);

  // Reader events
  closeReaderBtn.addEventListener('click', closePdfReader);
  if (fullscreenBtn) fullscreenBtn.addEventListener('click', toggleFullscreen);
  if (exitFullscreenBtn) exitFullscreenBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFullscreenUI);
  document.addEventListener('webkitfullscreenchange', updateFullscreenUI);
  window.addEventListener('resize', () => {
    if (readerOverlay && !readerOverlay.classList.contains('hidden') && activePdfDoc) {
      renderPageToCanvas(currentReaderPage, readerCanvas);
    }
  });
  setupAntiZoom();

  prevPageBtn.addEventListener('click', () => navigatePage('prev'));
  nextPageBtn.addEventListener('click', () => navigatePage('next'));
  pageCounterBtn.addEventListener('click', () => {
    jumpPageInput.value = currentReaderPage;
    jumpPageInput.max = totalReaderPages;
    jumpModal.classList.remove('hidden');
  });
  confirmJumpBtn.addEventListener('click', handleJump);
  jumpModal.addEventListener('click', (e) => {
    if (e.target === jumpModal) jumpModal.classList.add('hidden');
  });

  // Keyboard navigation
  window.addEventListener('keydown', (e) => {
    if (!readerOverlay.classList.contains('hidden')) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') navigatePage('next');
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') navigatePage('prev');
      if (e.key === 'Escape') closePdfReader();
    }
  });

  // Reader edge click & touch swipe navigation
  const readerViewport = document.getElementById('reader-viewport');
  let touchStartX = 0;
  let touchStartY = 0;

  readerViewport.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });

  readerViewport.addEventListener('touchend', (e) => {
    if (readerLoading.classList.contains('hidden') && !isFlipping && e.changedTouches.length === 1) {
      const deltaX = e.changedTouches[0].clientX - touchStartX;
      const deltaY = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
        if (deltaX < 0) navigatePage('next');
        else navigatePage('prev');
      }
    }
  }, { passive: true });

  readerViewport.addEventListener('click', (e) => {
    if (readerLoading.classList.contains('hidden') && !isFlipping) {
      const rect = readerViewport.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (x > rect.width * 0.65) navigatePage('next');
      else if (x < rect.width * 0.35) navigatePage('prev');
    }
  });
}

/* ── Add / Edit Modal Logic ────────────────────────────────────────────── */
function openAddModal() {
  editingBookId = null;
  modalTitle.textContent = 'Add New Book';
  bookForm.reset();
  bookIdInput.value = '';
  bookModal.classList.remove('hidden');
}

function openEditModal(book) {
  editingBookId = book.id;
  modalTitle.textContent = 'Edit Book';
  bookIdInput.value = book.id;
  titleInput.value = book.title;
  authorInput.value = book.author;
  coverUrlInput.value = book.coverUrl || '';
  statusSelect.value = book.status;
  bookModal.classList.remove('hidden');
}

function closeModal() {
  bookModal.classList.add('hidden');
  bookForm.reset();
  editingBookId = null;
}

async function handleFormSubmit(e) {
  e.preventDefault();
  const title = titleInput.value.trim();
  const author = authorInput.value.trim();
  const coverUrl = coverUrlInput.value.trim();
  const status = statusSelect.value;

  if (!title || !author) return;

  if (editingBookId) {
    const index = books.findIndex((b) => b.id === editingBookId);
    if (index !== -1) {
      books[index] = { ...books[index], title, author, coverUrl, status };
      await saveBookDB(books[index]);
    }
  } else {
    const newBook = {
      id: String(Date.now()),
      title,
      author,
      coverUrl,
      status,
      totalPages: 0,
      lastPageRead: 0,
      createdAt: Date.now(),
    };
    books.unshift(newBook);
    await saveBookDB(newBook);
  }

  closeModal();
  renderApp();
}

/* ── PDF Reader Viewer, Pre-rendering Cache & 3D Page Turn ───────────────── */
const pageCanvasCache = new Map();

async function openPdfReader(book) {
  activeBook = book;
  readerBookTitle.textContent = book.title;
  readerBookAuthor.textContent = book.author;
  pageCanvasCache.clear();

  readerStage.classList.add('hidden');
  readerLoading.classList.remove('hidden');
  readerOverlay.classList.remove('hidden');

  try {
    const pdfBlob = await getPdfBlobDB(book.id);
    if (!pdfBlob) {
      alert('PDF file not found in storage. Please upload the PDF again.');
      closePdfReader();
      return;
    }

    const arrayBuffer = await pdfBlob.arrayBuffer();
    activePdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    totalReaderPages = activePdfDoc.numPages;

    // Sync total pages in DB if needed
    if (book.totalPages !== totalReaderPages) {
      book.totalPages = totalReaderPages;
      await saveBookDB(book);
    }

    currentReaderPage = Math.max(1, Math.min(book.lastPageRead || 1, totalReaderPages));

    // Render page where user left off BEFORE revealing stage (no blank page flash)
    await renderPageToCanvas(currentReaderPage, readerCanvas);
    updateReaderUI();

    readerLoading.classList.add('hidden');
    readerStage.classList.remove('hidden');

    preloadAdjacentPages(currentReaderPage);
  } catch (err) {
    console.error('Error opening reader:', err);
    alert('Failed to load PDF. Please re-upload.');
    closePdfReader();
  }
}

function closePdfReader() {
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  }
  readerOverlay.classList.add('hidden');
  pageCanvasCache.clear();
  activePdfDoc = null;
  activeBook = null;
  renderApp();
}

async function renderPageToCanvas(pageNum, canvas) {
  if (!activePdfDoc || pageNum < 1 || pageNum > totalReaderPages) return;

  const page = await activePdfDoc.getPage(pageNum);
  const viewport0 = page.getViewport({ scale: 1 });

  const stage = document.getElementById('reader-stage');
  const viewportEl = document.getElementById('reader-viewport');
  const parentW = (stage && stage.clientWidth) || (viewportEl && viewportEl.clientWidth) || window.innerWidth;
  const parentH = (stage && stage.clientHeight) || (viewportEl && viewportEl.clientHeight) || window.innerHeight;

  const scale = Math.min(parentW / viewport0.width, parentH / viewport0.height);
  const viewport = page.getViewport({ scale });
  const dpr = window.devicePixelRatio || 1;

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;

  const ctx = canvas.getContext('2d');
  await page.render({
    canvasContext: ctx,
    viewport,
    transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
  }).promise;
}

// Render offscreen canvas for caching
async function getOrRenderCachedCanvas(pageNum) {
  if (pageCanvasCache.has(pageNum)) {
    return pageCanvasCache.get(pageNum);
  }
  const offscreen = document.createElement('canvas');
  await renderPageToCanvas(pageNum, offscreen);
  if (pageCanvasCache.size > 10) {
    const firstKey = pageCanvasCache.keys().next().value;
    pageCanvasCache.delete(firstKey);
  }
  pageCanvasCache.set(pageNum, offscreen);
  return offscreen;
}

function preloadAdjacentPages(pageNum) {
  if (!activePdfDoc) return;
  if (pageNum + 1 <= totalReaderPages) getOrRenderCachedCanvas(pageNum + 1);
  if (pageNum - 1 >= 1) getOrRenderCachedCanvas(pageNum - 1);
}

function copyCanvasContent(srcCanvas, destCanvas) {
  destCanvas.width = srcCanvas.width;
  destCanvas.height = srcCanvas.height;
  destCanvas.style.width = srcCanvas.style.width;
  destCanvas.style.height = srcCanvas.style.height;
  const ctx = destCanvas.getContext('2d');
  ctx.drawImage(srcCanvas, 0, 0);
}

function updateReaderUI() {
  currentPageNum.textContent = currentReaderPage;
  totalPageNum.textContent = totalReaderPages;
  prevPageBtn.disabled = currentReaderPage <= 1;
  nextPageBtn.disabled = currentReaderPage >= totalReaderPages;

  const pct = totalReaderPages > 0 ? Math.round((currentReaderPage / totalReaderPages) * 100) : 0;
  readerTopBar.style.width = `${pct}%`;
  readerRingPct.textContent = `${pct}%`;

  const circ = 106.8;
  const offset = circ - (pct / 100) * circ;
  readerRingFill.style.strokeDashoffset = offset;
  readerRingFill.style.stroke = pct === 100 ? '#16a34a' : '#6B46C1';

  // Save progress to DB & state
  if (activeBook) {
    activeBook.lastPageRead = currentReaderPage;
    if (pct === 100) activeBook.status = 'Finished';
    else if (currentReaderPage > 0 && activeBook.status === 'WantToRead') activeBook.status = 'CurrentlyReading';
    saveBookDB(activeBook);
  }
}

/* ── Ultra-Realistic 3D Page Turn Transition ────────────────────────────── */
async function navigatePage(dir) {
  if (isFlipping || !activePdfDoc) return;
  const target = dir === 'next' ? currentReaderPage + 1 : currentReaderPage - 1;
  if (target < 1 || target > totalReaderPages) return;

  isFlipping = true;

  const staticPage = document.getElementById('static-page');
  const arrivingPage = document.getElementById('arriving-page');
  const flippingWrapper = document.getElementById('flipping-wrapper');
  const frontCanvas = document.getElementById('front-canvas');
  const backCanvas = document.getElementById('back-canvas');
  const arrivingCanvas = document.getElementById('arriving-canvas');

  // 1. Snapshot current page canvas representation
  let currentCanvasObj = pageCanvasCache.get(currentReaderPage);
  if (!currentCanvasObj) {
    currentCanvasObj = await getOrRenderCachedCanvas(currentReaderPage);
  }

  // 2. Pre-fetch target page canvas
  const targetCanvasObj = await getOrRenderCachedCanvas(target);

  // 3. Setup 3D flip layers synchronously:
  if (dir === 'next') {
    // Turning forward (Page N -> Page N+1):
    // Leaf Front: Page N (current page user is leaving)
    // Leaf Back: Page N+1 (target page landing)
    // Arriving layer: Page N+1 (target page revealed underneath)
    copyCanvasContent(currentCanvasObj || readerCanvas, frontCanvas);
    if (backCanvas) copyCanvasContent(targetCanvasObj, backCanvas);
    if (arrivingCanvas) copyCanvasContent(targetCanvasObj, arrivingCanvas);

    staticPage.style.display = 'none';
    arrivingPage.style.display = 'flex';
    flippingWrapper.style.display = 'block';

    flippingWrapper.className = 'flipping-wrapper';
    void flippingWrapper.offsetWidth; // trigger reflow
    flippingWrapper.className = 'flipping-wrapper flip-next';
  } else {
    // Turning backward (Page N -> Page N-1):
    // Leaf Back: Page N (current page user is leaving from left)
    // Leaf Front: Page N-1 (target page landing on right)
    // Arriving layer: Page N-1 (target page revealed underneath)
    copyCanvasContent(targetCanvasObj, frontCanvas);
    if (backCanvas) copyCanvasContent(currentCanvasObj || readerCanvas, backCanvas);
    if (arrivingCanvas) copyCanvasContent(targetCanvasObj, arrivingCanvas);

    staticPage.style.display = 'none';
    arrivingPage.style.display = 'flex';
    flippingWrapper.style.display = 'block';

    flippingWrapper.className = 'flipping-wrapper';
    void flippingWrapper.offsetWidth; // trigger reflow
    flippingWrapper.className = 'flipping-wrapper flip-prev';
  }

  // 4. Complete transition after animation ends (480ms):
  const finishFlip = async () => {
    flippingWrapper.removeEventListener('animationend', finishFlip);
    clearTimeout(flipTimer);

    currentReaderPage = target;
    await renderPageToCanvas(currentReaderPage, readerCanvas);

    staticPage.style.display = 'flex';
    arrivingPage.style.display = 'none';
    flippingWrapper.className = 'flipping-wrapper';
    flippingWrapper.style.display = 'none';

    isFlipping = false;
    updateReaderUI();
    preloadAdjacentPages(currentReaderPage);
  };

  flippingWrapper.addEventListener('animationend', finishFlip, { once: true });
  clearTimeout(flipTimer);
  flipTimer = setTimeout(finishFlip, 500);
}

function handleJump() {
  const val = parseInt(jumpPageInput.value, 10);
  if (!isNaN(val) && val >= 1 && val <= totalReaderPages) {
    currentReaderPage = val;
    renderPageToCanvas(currentReaderPage, readerCanvas);
    updateReaderUI();
    preloadAdjacentPages(currentReaderPage);
    jumpModal.classList.add('hidden');
  }
}

/* ── Fullscreen & Anti-Zoom Utilities ─────────────────────────────────── */
function toggleFullscreen() {
  if (!document.fullscreenElement && !document.webkitFullscreenElement) {
    if (readerOverlay.requestFullscreen) {
      readerOverlay.requestFullscreen();
    } else if (readerOverlay.webkitRequestFullscreen) {
      readerOverlay.webkitRequestFullscreen();
    }
  } else {
    if (document.exitFullscreen) {
      document.exitFullscreen();
    } else if (document.webkitExitFullscreen) {
      document.webkitExitFullscreen();
    }
  }
}

function updateFullscreenUI() {
  const isFS = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  if (readerOverlay) {
    if (isFS) readerOverlay.classList.add('is-fullscreen');
    else readerOverlay.classList.remove('is-fullscreen');
  }
  if (fsIconEnter && fsIconExit) {
    if (isFS) {
      fsIconEnter.classList.add('hidden');
      fsIconExit.classList.remove('hidden');
    } else {
      fsIconEnter.classList.remove('hidden');
      fsIconExit.classList.add('hidden');
    }
  }
  if (readerOverlay && !readerOverlay.classList.contains('hidden') && activePdfDoc) {
    renderPageToCanvas(currentReaderPage, readerCanvas);
  }
}

function setupAntiZoom() {
  // Prevent iOS / mobile touch pinch zoom
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });

  // Prevent desktop Ctrl + mouse wheel zoom
  document.addEventListener('wheel', (e) => {
    if (e.ctrlKey) e.preventDefault();
  }, { passive: false });

  // Prevent multi-touch gesture zoom
  document.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length > 1) {
      e.preventDefault();
    }
  }, { passive: false });
}

/* ── PWA Installation Prompt ─────────────────────────────────────────── */
function setupPWA() {
  let deferredPrompt = null;
  const installBtn = document.getElementById('pwa-install-btn');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.classList.remove('hidden');
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      installBtn.classList.add('hidden');
      deferredPrompt = null;
    }
  });

  // Register service worker if available
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.log('SW registration note:', err);
    });
  }
}

function escapeHTML(str) {
  return str.replace(/[&<>'"]/g, (tag) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[tag] || tag));
}

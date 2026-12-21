/**
 * File Manager Module
 * Supports:
 * - Native File System Access API (showOpenFilePicker, showSaveFilePicker)
 * - Fallback file input upload and Blob download
 * - Drag and drop file loading
 * - LocalStorage autosave draft persistence
 * - Dirty state tracking and navigation warnings
 */

(function() {
  'use strict';

  const STORAGE_KEY_CONTENT = 'md_editor_content';
  const STORAGE_KEY_FILENAME = 'md_editor_filename';
  const STORAGE_KEY_PMD_STATE = 'md_editor_pmd_state';

  function isPmdFileName(name) {
    return /\.pmd$/i.test(String(name || '').trim());
  }

  function hasSupportedExtension(name) {
    return /\.(md|markdown|pmd)$/i.test(String(name || '').trim());
  }

  class FileManager {
    /**
     * @param {Object} options
     * @param {HTMLInputElement} options.titleInput - Document title text input
     * @param {HTMLElement} options.dirtyIndicator - Dirty dot indicator element
     * @param {HTMLInputElement} options.fileInput - Hidden input type="file" element
     * @param {Function} options.onContentLoaded - Callback when file is loaded: (content, filename) => void
     * @param {Function} options.onStatus - Status update callback: (msg, type) => void
     * @param {Function} [options.confirm] - Async confirmation callback: (opts) => Promise<boolean>
     * @param {Function} [options.promptSaveAs] - Async save-as filename prompt: (defaultName) => Promise<string|null>
     */
    constructor(options) {
      this.titleInput = options.titleInput;
      this.dirtyIndicator = options.dirtyIndicator;
      this.fileInput = options.fileInput;
      this.onContentLoaded = options.onContentLoaded;
      this.onStatus = options.onStatus;
      this.confirm = options.confirm || (async (opts) => window.confirm(opts.message || 'Are you sure?'));
      this.promptSaveAs = options.promptSaveAs || (async (defaultName) => {
        const res = window.prompt('Save As - Enter file name:', defaultName);
        return res ? res.trim() : null;
      });
      this.serializeForSave = options.serializeForSave || ((content) => content);

      this.currentHandle = null;
      this.currentFileName = 'Untitled.md';
      this.isDirty = false;
      this.autosaveTimer = null;

      this.initEvents();
    }

    initEvents() {
      // Document title input change
      if (this.titleInput) {
        this.titleInput.addEventListener('change', () => {
          let name = this.titleInput.value.trim();
          if (!name) name = 'Untitled.md';
          if (!hasSupportedExtension(name)) {
            name += '.md';
          }
          this.titleInput.value = name;
          this.currentFileName = name;
          localStorage.setItem(STORAGE_KEY_FILENAME, name);
          document.title = `${name} — novaMD`;
        });
      }

      // Hidden file input change (fallback loader)
      if (this.fileInput) {
        this.fileInput.addEventListener('change', async (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;

          if (this.isDirty) {
            const confirmed = await this.confirm({
              title: 'Unsaved Changes',
              message: `You have unsaved changes in "${this.currentFileName}".`,
              detail: `Opening "${file.name}" will discard your unsaved work. Would you like to proceed?`,
              confirmText: 'Discard & Open File',
              cancelText: 'Keep Editing',
              confirmVariant: 'danger',
              icon: 'warning'
            });
            if (!confirmed) {
              this.fileInput.value = '';
              return;
            }
          }

          this.readFileObject(file);
          this.fileInput.value = ''; // Reset for re-selection
        });
      }

      // Prevent accidental tab close when unsaved
      window.addEventListener('beforeunload', (e) => {
        if (this.isDirty) {
          e.preventDefault();
          e.returnValue = 'You have unsaved changes. Are you sure you want to leave?';
          return e.returnValue;
        }
      });

      // Drag and Drop files onto window
      this.initDragAndDrop();
    }

    initDragAndDrop() {
      const overlay = document.getElementById('drag-overlay');

      ['dragenter', 'dragover'].forEach(eventName => {
        window.addEventListener(eventName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (overlay) overlay.classList.add('active');
        }, false);
      });

      ['dragleave', 'drop'].forEach(eventName => {
        window.addEventListener(eventName, (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.target === overlay || eventName === 'drop') {
            if (overlay) overlay.classList.remove('active');
          }
        }, false);
      });

      window.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (overlay) overlay.classList.remove('active');

        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
          const file = files[0];
          if (this.isDirty) {
            const confirmed = await this.confirm({
              title: 'Unsaved Changes',
              message: `You have unsaved changes in "${this.currentFileName}".`,
              detail: `Opening "${file.name}" will discard your unsaved work. Would you like to proceed?`,
              confirmText: 'Discard & Open Dropped File',
              cancelText: 'Keep Editing',
              confirmVariant: 'danger',
              icon: 'warning'
            });
            if (!confirmed) return;
          }
          this.readFileObject(file);
        }
      });
    }

    /**
     * Mark document dirty/modified
     */
    setDirty(dirty = true) {
      this.isDirty = dirty;
      if (this.dirtyIndicator) {
        this.dirtyIndicator.classList.toggle('is-dirty', dirty);
      }
    }

    /**
     * Trigger autosave to localStorage (debounced)
     */
    scheduleAutosave(content) {
      this.setDirty(true);
      if (this.autosaveTimer) clearTimeout(this.autosaveTimer);

      this.autosaveTimer = setTimeout(() => {
        try {
          localStorage.setItem(STORAGE_KEY_CONTENT, content);
          localStorage.setItem(STORAGE_KEY_FILENAME, this.currentFileName);
        } catch (err) {
          console.warn('LocalStorage autosave failed:', err);
        }
      }, 500);
    }

    savePmdState(pmdState) {
      if (!pmdState || !pmdState.isPmd) {
        localStorage.removeItem(STORAGE_KEY_PMD_STATE);
        return;
      }
      const serializeState = (includeFonts) => JSON.stringify({
        isPmd: true,
        version: pmdState.version || '0.1',
        metaEntries: pmdState.metaEntries || [],
        meta: pmdState.meta || {},
        style: pmdState.style || '',
        assets: (pmdState.assetList || Array.from((pmdState.assets && pmdState.assets.values()) || []))
          .filter(a => includeFonts || !String(a.mediaType || '').startsWith('font/')),
        form: Array.from((pmdState.form && pmdState.form.entries()) || []),
        commentsText: pmdState.commentsText || '',
        signatureHeader: pmdState.signatureHeader || '',
        signature: pmdState.signature || ''
      });

      try {
        localStorage.setItem(STORAGE_KEY_PMD_STATE, serializeState(true));
      } catch (err) {
        try {
          localStorage.setItem(STORAGE_KEY_PMD_STATE, serializeState(false));
        } catch (err2) {
          console.warn('PMD state autosave failed:', err2);
        }
      }
    }

    loadPmdState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_PMD_STATE);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || !data.isPmd) return null;
        const assets = new Map();
        const allowedRestoredMimes = new Set([
          'image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/svg+xml',
          'font/ttf', 'font/otf', 'font/woff', 'font/woff2', 'application/font-woff'
        ]);
        const rawAssets = Array.isArray(data.assets) ? data.assets : [];
        const assetList = [];
        rawAssets.forEach(a => {
          if (
            a &&
            typeof a.id === 'string' &&
            /^[a-z0-9][a-z0-9._-]*$/.test(a.id) &&
            allowedRestoredMimes.has(String(a.mediaType || '').toLowerCase()) &&
            (a.encoding === 'utf8' || a.encoding === 'base64')
          ) {
            assets.set(a.id, a);
            assetList.push(a);
          }
        });
        const form = new Map(Array.isArray(data.form) ? data.form : []);
        return {
          isPmd: true,
          version: data.version || '0.1',
          metaEntries: Array.isArray(data.metaEntries) ? data.metaEntries : [],
          meta: data.meta || { title: '', authors: [], date: '', lang: '', subject: '', keywords: [], extra: [] },
          body: '',
          style: data.style || '',
          assets,
          assetList,
          layout: '',
          layoutValid: false,
          formEntries: Array.from(form.entries()).map(([name, value]) => ({ name, value })),
          form,
          commentsText: data.commentsText || '',
          comments: [],
          signatureHeader: data.signatureHeader || '',
          signature: data.signature || ''
        };
      } catch (err) {
        console.warn('Failed to load cached PMD state:', err);
        return null;
      }
    }

    clearPmdState() {
      localStorage.removeItem(STORAGE_KEY_PMD_STATE);
    }

    /**
     * Load initial content from localStorage or sample fallback
     */
    loadInitialContent() {
      const savedContent = localStorage.getItem(STORAGE_KEY_CONTENT);
      const savedName = localStorage.getItem(STORAGE_KEY_FILENAME);

      if (savedContent !== null) {
        const filename = savedName || 'Untitled.md';
        this.setFileName(filename);
        return savedContent;
      }

      // Default sample markdown
      this.setFileName('Welcome.md');
      return window.DEFAULT_MARKDOWN || '# Welcome to novaMD\n';
    }

    setFileName(name) {
      this.currentFileName = name;
      if (this.titleInput) this.titleInput.value = name;
      document.title = `${name} — novaMD`;
    }

    /**
     * Action: Create New Document
     */
    async newDocument() {
      if (this.isDirty) {
        const confirmNew = await this.confirm({
          title: 'Unsaved Changes',
          message: `You have unsaved changes in "${this.currentFileName}".`,
          detail: 'Creating a new document will discard these unsaved changes. Would you like to proceed?',
          confirmText: 'Discard & Create New',
          cancelText: 'Keep Editing',
          confirmVariant: 'danger',
          icon: 'warning'
        });
        if (!confirmNew) return false;
      }

      this.currentHandle = null;
      this.setFileName('Untitled.md');
      this.setDirty(false);
      localStorage.removeItem(STORAGE_KEY_CONTENT);
      localStorage.removeItem(STORAGE_KEY_FILENAME);
      this.clearPmdState();

      if (this.onContentLoaded) {
        this.onContentLoaded('', 'Untitled.md');
      }
      if (this.onStatus) {
        this.onStatus('New document created', 'success');
      }
      return true;
    }

    /**
     * Action: Open Document
     */
    async openFile() {
      if (this.isDirty) {
        const confirmOpen = await this.confirm({
          title: 'Unsaved Changes',
          message: `You have unsaved changes in "${this.currentFileName}".`,
          detail: 'Opening another file will discard your unsaved work. Would you like to proceed?',
          confirmText: 'Discard & Open File',
          cancelText: 'Keep Editing',
          confirmVariant: 'danger',
          icon: 'warning'
        });
        if (!confirmOpen) return;
      }

      // Try File System Access API
      if (typeof window.showOpenFilePicker === 'function' && window.isSecureContext) {
        try {
          const [handle] = await window.showOpenFilePicker({
            excludeAcceptAllOption: false,
            types: [
              {
                description: 'Markdown & Portable Markdown (*.md, *.markdown, *.pmd)',
                accept: {
                  'text/markdown': ['.md', '.markdown'],
                  'text/plain': ['.md', '.pmd', '.txt', '.text']
                }
              },
              {
                description: 'Portable Markdown (*.pmd)',
                accept: {
                  'text/plain': ['.pmd']
                }
              }
            ],
            multiple: false
          });

          const file = await handle.getFile();
          const text = await file.text();

          this.currentHandle = handle;
          this.setFileName(file.name);
          this.setDirty(false);

          if (this.onContentLoaded) {
            this.onContentLoaded(text, file.name);
          }
          if (this.onStatus) {
            this.onStatus(`Opened "${file.name}"`, 'success');
          }
          return;
        } catch (err) {
          if (err.name === 'AbortError') return; // User cancelled
          console.warn('File System Access API open failed, falling back to input:', err);
        }
      }

      // Fallback file input
      if (this.fileInput) {
        this.fileInput.click();
      }
    }

    /**
     * Helper to read File object from input or drag-and-drop
     */
    readFileObject(file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target.result;
        this.currentHandle = null;
        this.setFileName(file.name);
        this.setDirty(false);

        if (this.onContentLoaded) {
          this.onContentLoaded(text, file.name);
        }
        if (this.onStatus) {
          this.onStatus(`Loaded "${file.name}"`, 'success');
        }
      };
      reader.onerror = (e) => {
        console.error('Failed to read file:', e);
        if (this.onStatus) {
          this.onStatus('Failed to read file', 'error');
        }
      };
      reader.readAsText(file);
    }

    /**
     * Action: Save Document
     */
    async saveFile(content) {
      if (this.currentHandle) {
        try {
          const payload = this.serializeForSave(content, this.currentFileName);
          const writable = await this.currentHandle.createWritable();
          await writable.write(payload);
          await writable.close();

          this.setDirty(false);
          if (this.onStatus) {
            this.onStatus(`Saved to disk: ${this.currentFileName}`, 'success');
          }
          return true;
        } catch (err) {
          console.warn('Direct write failed, switching to Save As:', err);
          this.currentHandle = null;
        }
      }

      // If document already has a named file (not Untitled.md) and browser lacks File System Access API (e.g. Firefox)
      if (this.currentFileName && this.currentFileName !== 'Untitled.md' && typeof window.showSaveFilePicker !== 'function') {
        const payload = this.serializeForSave(content, this.currentFileName);
        this.downloadBlob(payload, this.currentFileName);
        this.setDirty(false);
        if (this.onStatus) {
          this.onStatus(`Saved "${this.currentFileName}"`, 'success');
        }
        return true;
      }

      // If no file handle or Untitled, trigger Save As
      return await this.saveFileAs(content);
    }

    /**
     * Action: Save As Document
     */
    async saveFileAs(content) {
      let suggestedName = this.currentFileName || 'Untitled.md';
      if (!hasSupportedExtension(suggestedName)) {
        suggestedName += '.md';
      }

      const mdFilter = {
        description: 'Markdown Document (*.md, *.markdown)',
        accept: {
          'text/markdown': ['.md', '.markdown'],
          'text/plain': ['.md', '.txt']
        }
      };
      const pmdFilter = {
        description: 'Portable Markdown (*.pmd)',
        accept: {
          'text/plain': ['.pmd']
        }
      };

      // Try File System Access API if supported in a secure context
      const hasFileSystemAccess = typeof window.showSaveFilePicker === 'function' && window.isSecureContext;

      if (hasFileSystemAccess) {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: suggestedName,
            excludeAcceptAllOption: false,
            types: isPmdFileName(suggestedName) ? [pmdFilter, mdFilter] : [mdFilter, pmdFilter]
          });

          const payload = this.serializeForSave(content, handle.name);
          const writable = await handle.createWritable();
          await writable.write(payload);
          await writable.close();

          this.currentHandle = handle;
          this.setFileName(handle.name);
          this.setDirty(false);

          if (this.onStatus) {
            this.onStatus(`Saved as "${handle.name}"`, 'success');
          }
          return true;
        } catch (err) {
          if (err.name === 'AbortError') {
            // User cancelled native file picker
            return false;
          }
          console.warn('showSaveFilePicker failed, falling back to download:', err);
        }
      }

      // Fallback: prompt for filename (custom modal in Firefox/Linux) then download Blob
      let chosenName = suggestedName;
      if (this.promptSaveAs) {
        chosenName = await this.promptSaveAs(suggestedName);
        if (!chosenName) {
          // User cancelled prompt
          return false;
        }
      }

      if (!hasSupportedExtension(chosenName)) {
        chosenName += isPmdFileName(suggestedName) ? '.pmd' : '.md';
      }

      const payload = this.serializeForSave(content, chosenName);
      this.downloadBlob(payload, chosenName);
      this.setFileName(chosenName);
      this.setDirty(false);
      if (this.onStatus) {
        this.onStatus(`Saved "${chosenName}"`, 'success');
      }
      return true;
    }

    /**
     * Download text as a file using Blob & object URL
     */
    downloadBlob(content, fileName) {
      const mime = isPmdFileName(fileName) ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8';
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        if (a.parentNode) {
          a.parentNode.removeChild(a);
        }
        URL.revokeObjectURL(url);
      }, 45000); // 45 seconds ensures Linux download managers finish streaming from blob
    }
  }

  window.FileManager = FileManager;
})();

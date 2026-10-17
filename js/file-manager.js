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
          if (!name.endsWith('.md') && !name.endsWith('.markdown')) {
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
                description: 'Markdown Files (*.md, *.markdown, *.txt)',
                accept: {
                  'text/markdown': ['.md', '.markdown'],
                  'text/plain': ['.md', '.txt', '.text']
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
          const writable = await this.currentHandle.createWritable();
          await writable.write(content);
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
        this.downloadBlob(content, this.currentFileName);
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
      if (!suggestedName.endsWith('.md') && !suggestedName.endsWith('.markdown')) {
        suggestedName += '.md';
      }

      // Try File System Access API if supported in a secure context
      const hasFileSystemAccess = typeof window.showSaveFilePicker === 'function' && window.isSecureContext;

      if (hasFileSystemAccess) {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: suggestedName,
            excludeAcceptAllOption: false,
            types: [
              {
                description: 'Markdown Document (*.md, *.markdown)',
                accept: {
                  'text/markdown': ['.md', '.markdown'],
                  'text/plain': ['.md', '.txt']
                }
              }
            ]
          });

          const writable = await handle.createWritable();
          await writable.write(content);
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

      if (!chosenName.endsWith('.md') && !chosenName.endsWith('.markdown')) {
        chosenName += '.md';
      }

      this.downloadBlob(content, chosenName);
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
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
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

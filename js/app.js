/**
 * Main Application Orchestrator
 * Connects Editor, Renderer, File Manager, PDF Exporter, UI Layout, Themes, and Shortcuts
 */

(function() {
  'use strict';

  const APP_VERSION = '0.41';
  window.APP_VERSION = APP_VERSION;

  // DOM Elements
  const elements = {
    // Containers
    splitContainer: document.getElementById('split-container'),
    editorPane: document.getElementById('editor-pane'),
    previewPane: document.getElementById('preview-pane'),
    resizer: document.getElementById('resizer'),
    preview: document.getElementById('preview'),
    editorTextarea: document.getElementById('editor'),
    lineNumbers: document.getElementById('line-numbers'),

    // File info
    documentTitle: document.getElementById('document-title'),
    dirtyIndicator: document.getElementById('dirty-indicator'),
    fileInput: document.getElementById('file-input'),

    // Header buttons
    btnNew: document.getElementById('btn-new'),
    btnOpen: document.getElementById('btn-open'),
    btnSave: document.getElementById('btn-save'),
    btnSaveAs: document.getElementById('btn-save-as'),
    btnExportPdf: document.getElementById('btn-export-pdf'),
    btnExportDocx: document.getElementById('btn-export-docx'),
    btnExportPmd: document.getElementById('btn-export-pmd'),
    btnPrintPdf: document.getElementById('btn-print-pdf'),

    // Views & Layout
    btnViewSplit: document.getElementById('btn-view-split'),
    btnViewEditor: document.getElementById('btn-view-editor'),
    btnViewPreview: document.getElementById('btn-view-preview'),
    btnSyncScroll: document.getElementById('btn-sync-scroll'),

    // Theme, Fullscreen & Help
    btnFullscreen: document.getElementById('btn-fullscreen'),
    fullscreenIconEnter: document.getElementById('fullscreen-icon-enter'),
    fullscreenIconExit: document.getElementById('fullscreen-icon-exit'),
    btnTheme: document.getElementById('btn-theme'),
    themeIconSun: document.getElementById('theme-icon-sun'),
    themeIconMoon: document.getElementById('theme-icon-moon'),
    btnHelp: document.getElementById('btn-help'),
    shortcutsDialog: document.getElementById('shortcuts-dialog'),
    tableDialog: document.getElementById('table-dialog'),
    btnInsertTableConfirm: document.getElementById('btn-insert-table-confirm'),
    tableRowsInput: document.getElementById('table-rows'),
    tableColsInput: document.getElementById('table-cols'),

    // Confirmation Modal
    confirmDialog: document.getElementById('confirm-dialog'),
    confirmTitle: document.getElementById('confirm-dialog-title'),
    confirmMessage: document.getElementById('confirm-dialog-message'),
    confirmDetail: document.getElementById('confirm-dialog-detail'),
    confirmIconContainer: document.getElementById('confirm-icon-container'),
    confirmBtnOk: document.getElementById('confirm-btn-ok'),
    confirmBtnCancel: document.getElementById('confirm-btn-cancel'),

    // Save As Modal
    saveAsDialog: document.getElementById('save-as-dialog'),
    saveAsInput: document.getElementById('save-as-input'),
    saveAsBtnSubmit: document.getElementById('save-as-btn-submit'),
    saveAsBtnCancel: document.getElementById('save-as-btn-cancel'),
    saveAsCloseX: document.getElementById('save-as-close-x'),

    // Formatting Toolbar
    fmtBold: document.getElementById('fmt-bold'),
    fmtItalic: document.getElementById('fmt-italic'),
    fmtStrike: document.getElementById('fmt-strike'),
    fmtH1: document.getElementById('fmt-h1'),
    fmtH2: document.getElementById('fmt-h2'),
    fmtH3: document.getElementById('fmt-h3'),
    fmtCode: document.getElementById('fmt-code'),
    fmtCodeblock: document.getElementById('fmt-codeblock'),
    fmtQuote: document.getElementById('fmt-quote'),
    fmtUl: document.getElementById('fmt-ul'),
    fmtOl: document.getElementById('fmt-ol'),
    fmtTask: document.getElementById('fmt-task'),
    fmtLink: document.getElementById('fmt-link'),
    fmtImage: document.getElementById('fmt-image'),
    fmtTable: document.getElementById('fmt-table'),
    fmtHr: document.getElementById('fmt-hr'),
    fmtPagebreak: document.getElementById('fmt-pagebreak'),

    // Status bar
    statCursor: document.getElementById('stat-cursor'),
    statSelection: document.getElementById('stat-selection'),
    statWords: document.getElementById('stat-words'),
    statChars: document.getElementById('stat-chars'),
    statReading: document.getElementById('stat-reading'),
    statusMessage: document.getElementById('status-message'),
    statusFormat: document.getElementById('status-format'),
    appVersion: document.getElementById('app-version'),
    toastContainer: document.getElementById('toast-container'),

    // PMD Inspector Dialog
    pmdDialog: document.getElementById('pmd-dialog'),
    pmdMetaTitle: document.getElementById('pmd-meta-title'),
    pmdMetaAuthors: document.getElementById('pmd-meta-authors'),
    pmdMetaDate: document.getElementById('pmd-meta-date'),
    pmdMetaLang: document.getElementById('pmd-meta-lang'),
    pmdMetaSubject: document.getElementById('pmd-meta-subject'),
    pmdMetaKeywords: document.getElementById('pmd-meta-keywords'),
    pmdAssetsList: document.getElementById('pmd-assets-list'),
    pmdAssetInput: document.getElementById('pmd-asset-input'),
    btnPmdAddAsset: document.getElementById('btn-pmd-add-asset'),
    pmdValidationList: document.getElementById('pmd-validation-list'),
    btnPmdApplyMeta: document.getElementById('btn-pmd-apply-meta'),
    btnPmdDialogExport: document.getElementById('btn-pmd-dialog-export'),

    // Highlight styles
    hljsLight: document.getElementById('hljs-light'),
    hljsDark: document.getElementById('hljs-dark')
  };

  class App {
    static VERSION = APP_VERSION;

    constructor() {
      this.isSyncScrollActive = true;
      this.isScrollingEditor = false;
      this.isScrollingPreview = false;
      this.scrollTimeout = null;
      this.pmdState = null;

      if (elements.appVersion) {
        elements.appVersion.textContent = `v${APP_VERSION}`;
      }

      this.initModules();
      this.initLayoutResizer();
      this.initViewToggles();
      this.initTheme();
      this.initFullscreen();
      this.initFormattingToolbar();
      this.initShortcuts();
      this.initDialogs();
      this.initPmdInspector();
      this.initSyncScroll();

      // Load initial content
      let initialText = this.fileManager.loadInitialContent();
      if (window.PmdEngine && window.PmdEngine.isPmd(initialText)) {
        const parsed = window.PmdEngine.parse(initialText);
        this.pmdState = parsed;
        this.fileManager.savePmdState(parsed);
        initialText = parsed.body;
      } else if (/\.pmd$/i.test(this.fileManager.currentFileName)) {
        this.pmdState = this.fileManager.loadPmdState();
      }
      this.editor.setValue(initialText);
      this.render();
      this.fileManager.setDirty(false);
    }

    /**
     * Show animated toast message in UI
     */
    showToast(message, type = 'info') {
      const toast = document.createElement('div');
      toast.className = `toast toast-${type}`;
      toast.textContent = message;
      elements.toastContainer.appendChild(toast);

      if (elements.statusMessage) {
        elements.statusMessage.textContent = message;
      }

      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(16px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
      }, 3000);
    }

    /**
     * Show custom accessible confirmation modal
     * @param {Object} options
     * @returns {Promise<boolean>}
     */
    showConfirm(options = {}) {
      return new Promise((resolve) => {
        const {
          title = 'Are you sure?',
          message = 'Please confirm this action.',
          detail = '',
          confirmText = 'Confirm',
          cancelText = 'Cancel',
          confirmVariant = 'danger',
          icon = 'warning'
        } = options;

        const dialog = elements.confirmDialog;
        if (!dialog) {
          resolve(window.confirm(message));
          return;
        }

        elements.confirmTitle.textContent = title;
        elements.confirmMessage.textContent = message;
        elements.confirmDetail.textContent = detail;
        elements.confirmDetail.style.display = detail ? 'block' : 'none';

        elements.confirmBtnOk.textContent = confirmText;
        elements.confirmBtnOk.className = `btn btn-${confirmVariant}`;
        elements.confirmBtnCancel.textContent = cancelText;

        // Set icon
        elements.confirmIconContainer.className = `confirm-icon-box ${icon}`;
        if (icon === 'warning' || icon === 'danger') {
          elements.confirmIconContainer.innerHTML = `<svg viewBox="0 0 16 16" width="22" height="22" fill="currentColor"><path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>`;
        } else {
          elements.confirmIconContainer.innerHTML = `<svg viewBox="0 0 16 16" width="22" height="22" fill="currentColor"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`;
        }

        let settled = false;
        const cleanup = (result) => {
          if (settled) return;
          settled = true;
          dialog.removeEventListener('close', onClose);
          dialog.removeEventListener('cancel', onCancel);
          elements.confirmBtnOk.removeEventListener('click', onOk);
          elements.confirmBtnCancel.removeEventListener('click', onCancelClick);
          if (dialog.open) dialog.close();
          resolve(result);
        };

        const onOk = () => cleanup(true);
        const onCancelClick = () => cleanup(false);
        const onClose = () => cleanup(false);
        const onCancel = (e) => {
          e.preventDefault();
          cleanup(false);
        };

        elements.confirmBtnOk.addEventListener('click', onOk);
        elements.confirmBtnCancel.addEventListener('click', onCancelClick);
        dialog.addEventListener('close', onClose);
        dialog.addEventListener('cancel', onCancel);

        dialog.showModal();
        elements.confirmBtnCancel.focus();
      });
    }

    /**
     * Show custom Save As modal dialog to pick filename
     * @param {string} defaultName
     * @returns {Promise<string|null>} Chosen filename or null if cancelled
     */
    showSaveAsPrompt(defaultName = 'Untitled.md') {
      return new Promise((resolve) => {
        const dialog = elements.saveAsDialog;
        const input = elements.saveAsInput;
        const btnSubmit = elements.saveAsBtnSubmit;
        const btnCancel = elements.saveAsBtnCancel;
        const btnCloseX = elements.saveAsCloseX;

        if (!dialog || !input) {
          const res = window.prompt('Save As - Enter file name:', defaultName);
          resolve(res ? res.trim() : null);
          return;
        }

        input.value = defaultName;

        let settled = false;
        const cleanup = (result) => {
          if (settled) return;
          settled = true;
          dialog.removeEventListener('close', onClose);
          dialog.removeEventListener('cancel', onCancel);
          btnSubmit.removeEventListener('click', onSubmit);
          btnCancel.removeEventListener('click', onCancelClick);
          if (btnCloseX) btnCloseX.removeEventListener('click', onCancelClick);
          input.removeEventListener('keydown', onKeyDown);
          if (dialog.open) dialog.close();
          resolve(result);
        };

        const onSubmit = () => {
          let name = input.value.trim();
          if (!name) name = 'Untitled.md';
          cleanup(name);
        };
        const onCancelClick = () => cleanup(null);
        const onClose = () => cleanup(null);
        const onCancel = (e) => {
          e.preventDefault();
          cleanup(null);
        };
        const onKeyDown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onSubmit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cleanup(null);
          }
        };

        btnSubmit.addEventListener('click', onSubmit);
        btnCancel.addEventListener('click', onCancelClick);
        if (btnCloseX) btnCloseX.addEventListener('click', onCancelClick);
        dialog.addEventListener('close', onClose);
        dialog.addEventListener('cancel', onCancel);
        input.addEventListener('keydown', onKeyDown);

        dialog.showModal();
        input.focus();
        const dotIndex = defaultName.lastIndexOf('.');
        if (dotIndex > 0) {
          input.setSelectionRange(0, dotIndex);
        } else {
          input.select();
        }
      });
    }

    /**
     * Initialize core modules
     */
    initModules() {
      // 1. Renderer
      this.renderer = new window.MarkdownRenderer();

      // 2. Editor
      this.editor = new window.MarkdownEditor(
        elements.editorTextarea,
        elements.lineNumbers,
        (content) => {
          if (this.pmdState) {
            this.pmdState.layoutValid = false;
            this.fileManager.savePmdState(this.pmdState);
          }
          this.render();
          this.fileManager.scheduleAutosave(content);
        },
        (stats) => this.updateStats(stats)
      );

      // 3. File Manager
      this.fileManager = new window.FileManager({
        titleInput: elements.documentTitle,
        dirtyIndicator: elements.dirtyIndicator,
        fileInput: elements.fileInput,
        onContentLoaded: (content, filename) => {
          const isPmdFile = Boolean(window.PmdEngine && (/\.pmd$/i.test(filename) || window.PmdEngine.isPmd(content)));
          if (isPmdFile) {
            const parsed = window.PmdEngine.parse(content);
            this.pmdState = parsed;
            this.fileManager.savePmdState(parsed);
            this.editor.setValue(parsed.body);
            this.render();
            const val = window.PmdEngine.validate(parsed);
            if (!val.valid) {
              this.showToast(`Loaded "${filename}" (${val.errors.length} PMD issue(s))`, 'info');
            } else {
              this.showToast(`Loaded Portable Markdown "${filename}"`, 'success');
            }
          } else {
            this.pmdState = null;
            this.fileManager.clearPmdState();
            this.editor.setValue(content);
            this.render();
            this.showToast(`Loaded "${filename}"`, 'success');
          }
        },
        serializeForSave: (rawContent, targetFileName) => {
          if (window.PmdEngine && (/\.pmd$/i.test(targetFileName) || window.PmdEngine.isPmd(rawContent))) {
            const result = window.PmdEngine.convertGfmToPmd(rawContent, {
              fileName: targetFileName,
              previewElement: elements.preview,
              existingPmdState: this.pmdState
            });
            this.pmdState = result.doc;
            this.fileManager.savePmdState(result.doc);
            if (window.PmdEngine.isPmd(rawContent)) {
              this.editor.setValue(result.doc.body);
              this.render();
            } else {
              this.updatePmdStatusUi(result.validation);
            }
            return result.text;
          }
          if (this.pmdState) {
            this.pmdState = null;
            this.fileManager.clearPmdState();
            this.updatePmdStatusUi();
          }
          return rawContent;
        },
        onStatus: (msg, type) => this.showToast(msg, type),
        confirm: (opts) => this.showConfirm(opts),
        promptSaveAs: (defaultName) => this.showSaveAsPrompt(defaultName)
      });

      // 4. PDF, DOCX & PMD Exporters
      this.pdfExporter = new window.PdfExporter(
        elements.preview,
        () => this.fileManager.currentFileName,
        (msg, type) => this.showToast(msg, type)
      );

      this.docxExporter = new window.DocxExporter(
        elements.preview,
        () => this.fileManager.currentFileName,
        (msg, type) => this.showToast(msg, type)
      );

      if (window.PmdExporter) {
        this.pmdExporter = new window.PmdExporter(
          () => this.editor.getValue(),
          () => this.fileManager.currentFileName,
          () => elements.preview,
          () => this.pmdState,
          (msg, type) => this.showToast(msg, type)
        );
      }

      // Header button bindings
      elements.btnNew.addEventListener('click', async () => {
        const created = await this.fileManager.newDocument();
        if (created) {
          this.pmdState = null;
          this.editor.setValue('');
          this.render();
        }
      });
      elements.btnOpen.addEventListener('click', () => this.fileManager.openFile());
      elements.btnSave.addEventListener('click', () => this.fileManager.saveFile(this.editor.getValue()));
      elements.btnSaveAs.addEventListener('click', () => this.fileManager.saveFileAs(this.editor.getValue()));
      elements.btnExportPdf.addEventListener('click', () => this.pdfExporter.exportDirectPdf());
      if (elements.btnExportDocx) {
        elements.btnExportDocx.addEventListener('click', () => this.docxExporter.exportDocx());
      }
      if (elements.btnExportPmd && this.pmdExporter) {
        elements.btnExportPmd.addEventListener('click', () => {
          const res = this.pmdExporter.exportPmd();
          if (res && res.validation) {
            this.updatePmdStatusUi(res.validation);
          }
        });
      }
      elements.btnPrintPdf.addEventListener('click', () => this.pdfExporter.exportNativePrint());
    }

    /**
     * Render current markdown (or active PMD body) to preview pane
     */
    render() {
      const markdown = this.editor.getValue();
      const html = this.renderer.render(markdown, this.pmdState);
      const pmdMeta = this.renderer.lastPmdMeta;

      elements.preview.classList.toggle('pmd-preview', Boolean(pmdMeta && pmdMeta.isPmd));
      elements.preview.classList.toggle('pmd-has-style', Boolean(pmdMeta && pmdMeta.hasStyle));
      elements.preview.innerHTML = html;

      // Attach code copying, GFM task checkbox sync, and PMD interactive form fields
      this.renderer.attachInteractivity(
        elements.preview,
        (taskIndex, newChecked) => {
          this.editor.toggleTaskCheckbox(taskIndex, newChecked);
        },
        (fieldName, newValue) => {
          this.handlePmdFormChange(fieldName, newValue);
        }
      );

      this.updatePmdStatusUi();
    }

    handlePmdFormChange(fieldName, value) {
      if (!fieldName || !window.PmdEngine) return;
      if (!this.pmdState && this.renderer.lastPmdMeta && this.renderer.lastPmdMeta.doc) {
        this.pmdState = this.renderer.lastPmdMeta.doc;
      }
      if (!this.pmdState) return;
      if (!(this.pmdState.form instanceof Map)) {
        this.pmdState.form = new Map();
      }
      const trimmed = String(value == null ? '' : value).replace(/\r?\n/g, ' ').trim();
      if (trimmed === '') {
        this.pmdState.form.delete(fieldName);
      } else {
        this.pmdState.form.set(fieldName, trimmed);
      }
      this.pmdState.layoutValid = false;
      this.fileManager.setDirty(true);
      this.fileManager.savePmdState(this.pmdState);
      this.updatePmdStatusUi();
    }

    getActivePmdDocForValidation() {
      if (!window.PmdEngine) return null;
      const editorVal = this.editor.getValue();
      if (window.PmdEngine.isPmd(editorVal) && (!this.pmdState || !this.pmdState.isPmd)) {
        return window.PmdEngine.parse(editorVal);
      }
      if (this.pmdState && this.pmdState.isPmd) {
        return {
          ...this.pmdState,
          body: editorVal.replace(/\r\n?/g, '\n'),
          metaEntries: window.PmdEngine.syncMetaEntries(this.pmdState.meta || {})
        };
      }
      return null;
    }

    updatePmdStatusUi(precomputedValidation = null) {
      if (!elements.statusFormat) return;
      elements.statusFormat.classList.remove('status-badge-valid', 'status-badge-warn');
      const activeDoc = this.getActivePmdDocForValidation();
      if (activeDoc && window.PmdEngine) {
        const val = precomputedValidation || window.PmdEngine.validate(activeDoc);
        const ver = activeDoc.version || '0.1';
        if (val.valid) {
          elements.statusFormat.textContent = `PMD ${ver} · Valid`;
          elements.statusFormat.classList.add('status-badge-valid');
          elements.statusFormat.title = 'Valid PMD container — click to inspect metadata, assets, and validation';
        } else {
          elements.statusFormat.textContent = `PMD ${ver} · ${val.errors.length} Issue${val.errors.length === 1 ? '' : 's'}`;
          elements.statusFormat.classList.add('status-badge-warn');
          elements.statusFormat.title = `${val.errors.length} PMD validation issue(s) — click to inspect`;
        }
      } else {
        elements.statusFormat.textContent = 'Markdown (GFM)';
        elements.statusFormat.title = 'Click to inspect or configure Portable Markdown (PMD) metadata and assets';
      }
    }

    ensureMutablePmdState() {
      if (!window.PmdEngine) return null;
      if (!this.pmdState) {
        const conv = window.PmdEngine.convertGfmToPmd(this.editor.getValue(), {
          fileName: this.fileManager.currentFileName,
          previewElement: elements.preview,
          existingPmdState: null
        });
        this.pmdState = {
          ...conv.doc,
          body: this.editor.getValue().replace(/\r\n?/g, '\n')
        };
      }
      return this.pmdState;
    }

    initPmdInspector() {
      if (!elements.pmdDialog || !window.PmdEngine) return;

      const openInspector = () => {
        this.populatePmdDialog();
        elements.pmdDialog.showModal();
      };

      if (elements.statusFormat) elements.statusFormat.addEventListener('click', openInspector);

      if (elements.btnPmdAddAsset && elements.pmdAssetInput) {
        elements.btnPmdAddAsset.addEventListener('click', () => elements.pmdAssetInput.click());
        elements.pmdAssetInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;

          const MAX_ASSET_BYTES = 10 * 1024 * 1024;
          const ALLOWED_ASSET_MIME = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml']);
          const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
          const isAllowedExt = /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name);

          if (file.size > MAX_ASSET_BYTES) {
            this.showToast('Image asset exceeds 10 MB limit.', 'error');
            elements.pmdAssetInput.value = '';
            return;
          }
          if ((!file.type && !isAllowedExt) || (file.type && !ALLOWED_ASSET_MIME.has(file.type))) {
            this.showToast('Unsupported image format. Allowed: PNG, JPEG, GIF, WebP, SVG.', 'error');
            elements.pmdAssetInput.value = '';
            return;
          }

          const pmdDoc = this.ensureMutablePmdState();
          if (!pmdDoc) return;

          const reader = new FileReader();
          reader.onload = () => {
            let baseId = file.name.toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '') || 'asset';
            let uniqueId = baseId;
            let n = 2;
            while (pmdDoc.assets.has(uniqueId)) {
              uniqueId = `${baseId}-${n++}`;
            }

            let asset;
            if (isSvg) {
              asset = { id: uniqueId, mediaType: 'image/svg+xml', encoding: 'utf8', rawContent: String(reader.result || '') };
            } else {
              const dataUrl = String(reader.result || '');
              const comma = dataUrl.indexOf(',');
              const b64 = comma !== -1 ? dataUrl.slice(comma + 1) : '';
              const mimeMatch = dataUrl.match(/^data:(image\/(?:png|jpeg|gif|webp));base64,/i);
              const mediaType = mimeMatch ? mimeMatch[1].toLowerCase() : (ALLOWED_ASSET_MIME.has(file.type) ? file.type : 'image/png');
              asset = { id: uniqueId, mediaType, encoding: 'base64', rawContent: b64 };
            }

            pmdDoc.assets.set(uniqueId, asset);
            if (!Array.isArray(pmdDoc.assetList)) pmdDoc.assetList = [];
            pmdDoc.assetList.push(asset);

            const alt = file.name.replace(/\.[^.]+$/, '').replace(/[\[\]\r\n\\]/g, '') || 'image';
            const ta = elements.editorTextarea;
            this.editor.executeReplacement(ta.selectionStart, ta.selectionEnd, `![${alt}](asset:${uniqueId})`);
            this.fileManager.savePmdState(pmdDoc);
            this.populatePmdDialog();
            this.showToast(`Embedded asset "${uniqueId}"`, 'success');
          };
          if (isSvg) reader.readAsText(file);
          else reader.readAsDataURL(file);
          elements.pmdAssetInput.value = '';
        });
      }

      const applyDialogMetadata = () => {
        const pmdDoc = this.ensureMutablePmdState();
        if (!pmdDoc) return;
        pmdDoc.meta = {
          ...(pmdDoc.meta || { extra: [] }),
          title: (elements.pmdMetaTitle.value || '').trim(),
          authors: (elements.pmdMetaAuthors.value || '').split(',').map(s => s.trim()).filter(Boolean),
          date: (elements.pmdMetaDate.value || '').trim(),
          lang: (elements.pmdMetaLang.value || '').trim(),
          subject: (elements.pmdMetaSubject.value || '').trim(),
          keywords: (elements.pmdMetaKeywords.value || '').split(',').map(s => s.trim()).filter(Boolean)
        };
        pmdDoc.metaEntries = window.PmdEngine.syncMetaEntries(pmdDoc.meta);
        pmdDoc.layoutValid = false;
        this.fileManager.setDirty(true);
        this.fileManager.savePmdState(pmdDoc);
        this.updatePmdStatusUi();
      };

      if (elements.btnPmdApplyMeta) {
        elements.btnPmdApplyMeta.addEventListener('click', () => {
          applyDialogMetadata();
          elements.pmdDialog.close();
          this.showToast('Updated PMD metadata', 'success');
        });
      }

      if (elements.btnPmdDialogExport && this.pmdExporter) {
        elements.btnPmdDialogExport.addEventListener('click', () => {
          applyDialogMetadata();
          elements.pmdDialog.close();
          const res = this.pmdExporter.exportPmd();
          if (res && res.validation) this.updatePmdStatusUi(res.validation);
        });
      }
    }

    populatePmdDialog() {
      if (!window.PmdEngine) return;
      const active = this.getActivePmdDocForValidation();
      const previewDoc = active || window.PmdEngine.convertGfmToPmd(this.editor.getValue(), {
        fileName: this.fileManager.currentFileName,
        previewElement: elements.preview
      }).doc;

      const meta = previewDoc.meta || {};
      elements.pmdMetaTitle.value = meta.title || '';
      elements.pmdMetaAuthors.value = (meta.authors || []).join(', ');
      elements.pmdMetaDate.value = meta.date || '';
      elements.pmdMetaLang.value = meta.lang || '';
      elements.pmdMetaSubject.value = meta.subject || '';
      elements.pmdMetaKeywords.value = (meta.keywords || []).join(', ');

      // Render assets list
      const assetsContainer = elements.pmdAssetsList;
      assetsContainer.innerHTML = '';
      const assetArr = previewDoc.assetList && previewDoc.assetList.length
        ? previewDoc.assetList
        : Array.from((previewDoc.assets && previewDoc.assets.values()) || []);
      if (assetArr.length === 0) {
        const emptyMsg = document.createElement('p');
        emptyMsg.className = 'pmd-empty-note';
        emptyMsg.textContent = 'No embedded assets yet. Images will be embedded automatically on .pmd export, or use "Embed Image Asset".';
        assetsContainer.appendChild(emptyMsg);
      } else {
        assetArr.forEach(asset => {
          const row = document.createElement('div');
          row.className = 'pmd-asset-item';

          const info = document.createElement('div');
          info.className = 'pmd-asset-info';
          const idSpan = document.createElement('code');
          idSpan.textContent = `asset:${asset.id}`;
          const metaSpan = document.createElement('span');
          metaSpan.className = 'pmd-asset-type';
          metaSpan.textContent = `${asset.mediaType} (${asset.encoding})`;
          info.appendChild(idSpan);
          info.appendChild(metaSpan);
          row.appendChild(info);

          const actions = document.createElement('div');
          actions.className = 'pmd-asset-actions';
          if (String(asset.mediaType || '').startsWith('image/') && this.pmdState) {
            const insertBtn = document.createElement('button');
            insertBtn.type = 'button';
            insertBtn.className = 'btn';
            insertBtn.textContent = 'Insert';
            insertBtn.addEventListener('click', () => {
              const ta = elements.editorTextarea;
              this.editor.executeReplacement(ta.selectionStart, ta.selectionEnd, `![${asset.id}](asset:${asset.id})`);
              elements.pmdDialog.close();
            });
            actions.appendChild(insertBtn);

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'btn';
            delBtn.textContent = 'Remove';
            delBtn.addEventListener('click', () => {
              this.pmdState.assets.delete(asset.id);
              this.pmdState.assetList = this.pmdState.assetList.filter(a => a.id !== asset.id);
              this.fileManager.setDirty(true);
              this.fileManager.savePmdState(this.pmdState);
              this.render();
              this.populatePmdDialog();
            });
            actions.appendChild(delBtn);
          }
          row.appendChild(actions);
          assetsContainer.appendChild(row);
        });
      }

      // Render validation results
      const valContainer = elements.pmdValidationList;
      valContainer.innerHTML = '';
      const val = window.PmdEngine.validate(previewDoc);
      if (val.valid) {
        const ok = document.createElement('div');
        ok.className = 'pmd-val-ok';
        ok.textContent = active
          ? 'Valid PMD 0.1 container (0 errors).'
          : 'GFM document converts cleanly to a valid PMD 0.1 container (0 errors).';
        valContainer.appendChild(ok);
      } else {
        val.errors.forEach(err => {
          const item = document.createElement('div');
          item.className = 'pmd-val-error';
          const codeEl = document.createElement('code');
          codeEl.textContent = err.code;
          const msgEl = document.createElement('span');
          msgEl.textContent = ` (line ${err.line}): ${err.message}`;
          item.appendChild(codeEl);
          item.appendChild(msgEl);
          valContainer.appendChild(item);
        });
      }
    }

    /**
     * Update status bar statistics
     */
    updateStats(stats) {
      if (!stats) return;
      elements.statCursor.textContent = `Ln ${stats.line}, Col ${stats.col}`;
      if (stats.selectionLength > 0) {
        elements.statSelection.classList.remove('hidden');
        elements.statSelection.textContent = `${stats.selectionLength} selected`;
      } else {
        elements.statSelection.classList.add('hidden');
      }
      elements.statWords.textContent = `${stats.words.toLocaleString()} words`;
      elements.statChars.textContent = `${stats.chars.toLocaleString()} chars`;
      elements.statReading.textContent = stats.readingTime;
    }

    /**
     * Initialize Split Container Draggable Resizer
     */
    initLayoutResizer() {
      const resizer = elements.resizer;
      const container = elements.splitContainer;
      const editorPane = elements.editorPane;
      let isDragging = false;

      const onMouseDown = (e) => {
        isDragging = true;
        resizer.classList.add('is-dragging');
        document.body.style.cursor = window.innerWidth <= 768 ? 'row-resize' : 'col-resize';
        document.body.style.userSelect = 'none';
      };

      const onMouseMove = (e) => {
        if (!isDragging) return;
        const containerRect = container.getBoundingClientRect();
        const isVertical = window.innerWidth <= 768;

        let percentage;
        if (isVertical) {
          const clientY = e.touches ? e.touches[0].clientY : e.clientY;
          const offsetTop = clientY - containerRect.top;
          percentage = (offsetTop / containerRect.height) * 100;
        } else {
          const clientX = e.touches ? e.touches[0].clientX : e.clientX;
          const offsetLeft = clientX - containerRect.left;
          percentage = (offsetLeft / containerRect.width) * 100;
        }

        // Clamping between 15% and 85%
        percentage = Math.max(15, Math.min(85, percentage));
        editorPane.style.flex = `0 0 ${percentage}%`;
      };

      const onMouseUp = () => {
        if (!isDragging) return;
        isDragging = false;
        resizer.classList.remove('is-dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      // Mouse Events
      resizer.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);

      // Touch Events
      resizer.addEventListener('touchstart', onMouseDown, { passive: true });
      window.addEventListener('touchmove', onMouseMove, { passive: true });
      window.addEventListener('touchend', onMouseUp);

      // Double Click to Reset to 50%
      resizer.addEventListener('dblclick', () => {
        editorPane.style.flex = '0 0 50%';
        this.showToast('Split layout reset to 50%', 'info');
      });

      // Keyboard Accessibility on Resizer
      resizer.addEventListener('keydown', (e) => {
        const currentFlex = parseFloat(editorPane.style.flexBasis || '50');
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          editorPane.style.flex = `0 0 ${Math.max(15, currentFlex - 2)}%`;
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          editorPane.style.flex = `0 0 ${Math.min(85, currentFlex + 2)}%`;
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          editorPane.style.flex = '0 0 50%';
        }
      });
    }

    /**
     * Initialize Layout View Mode Toggles (Split, Editor, Preview)
     */
    initViewToggles() {
      const setViewMode = (mode) => {
        elements.splitContainer.classList.remove('view-editor-only', 'view-preview-only');
        elements.btnViewSplit.classList.remove('active');
        elements.btnViewEditor.classList.remove('active');
        elements.btnViewPreview.classList.remove('active');

        if (mode === 'editor') {
          elements.splitContainer.classList.add('view-editor-only');
          elements.btnViewEditor.classList.add('active');
        } else if (mode === 'preview') {
          elements.splitContainer.classList.add('view-preview-only');
          elements.btnViewPreview.classList.add('active');
        } else {
          elements.btnViewSplit.classList.add('active');
        }
      };

      elements.btnViewSplit.addEventListener('click', () => setViewMode('split'));
      elements.btnViewEditor.addEventListener('click', () => setViewMode('editor'));
      elements.btnViewPreview.addEventListener('click', () => setViewMode('preview'));

      // On mobile screens (<= 768px), default to full-width editor for optimal writing experience
      if (window.innerWidth <= 768) {
        setViewMode('editor');
      }
    }

    /**
     * Synchronized Scrolling between Editor and Preview
     */
    initSyncScroll() {
      const editorArea = elements.editorTextarea;
      const previewArea = elements.previewPane;

      elements.btnSyncScroll.addEventListener('click', () => {
        this.isSyncScrollActive = !this.isSyncScrollActive;
        elements.btnSyncScroll.classList.toggle('active', this.isSyncScrollActive);
        this.showToast(this.isSyncScrollActive ? 'Synchronized scrolling ON' : 'Synchronized scrolling OFF', 'info');
      });

      editorArea.addEventListener('scroll', () => {
        if (!this.isSyncScrollActive || this.isScrollingPreview) return;
        if (elements.splitContainer.classList.contains('view-editor-only') || elements.splitContainer.classList.contains('view-preview-only')) return;
        this.isScrollingEditor = true;

        const editorMax = editorArea.scrollHeight - editorArea.clientHeight;
        if (editorMax > 0) {
          const ratio = editorArea.scrollTop / editorMax;
          const previewMax = previewArea.scrollHeight - previewArea.clientHeight;
          previewArea.scrollTop = ratio * previewMax;
        }

        clearTimeout(this.scrollTimeout);
        this.scrollTimeout = setTimeout(() => {
          this.isScrollingEditor = false;
        }, 100);
      });

      previewArea.addEventListener('scroll', () => {
        if (!this.isSyncScrollActive || this.isScrollingEditor) return;
        if (elements.splitContainer.classList.contains('view-editor-only') || elements.splitContainer.classList.contains('view-preview-only')) return;
        this.isScrollingPreview = true;

        const previewMax = previewArea.scrollHeight - previewArea.clientHeight;
        if (previewMax > 0) {
          const ratio = previewArea.scrollTop / previewMax;
          const editorMax = editorArea.scrollHeight - editorArea.clientHeight;
          editorArea.scrollTop = ratio * editorMax;
        }

        clearTimeout(this.scrollTimeout);
        this.scrollTimeout = setTimeout(() => {
          this.isScrollingPreview = false;
        }, 100);
      });
    }

    /**
     * Initialize Dark/Light Theme Switching
     */
    initTheme() {
      const savedTheme = localStorage.getItem('md_editor_theme');
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const currentTheme = savedTheme || (prefersDark ? 'dark' : 'light');

      this.applyTheme(currentTheme);

      elements.btnTheme.addEventListener('click', () => {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const nextTheme = isDark ? 'light' : 'dark';
        this.applyTheme(nextTheme);
        localStorage.setItem('md_editor_theme', nextTheme);
        this.showToast(`Switched to ${nextTheme} theme`, 'info');
      });
    }

    applyTheme(theme) {
      document.documentElement.setAttribute('data-theme', theme);

      if (theme === 'dark') {
        elements.themeIconSun.classList.remove('hidden');
        elements.themeIconMoon.classList.add('hidden');
        elements.hljsDark.removeAttribute('disabled');
        elements.hljsLight.setAttribute('disabled', 'true');
      } else {
        elements.themeIconSun.classList.add('hidden');
        elements.themeIconMoon.classList.remove('hidden');
        elements.hljsLight.removeAttribute('disabled');
        elements.hljsDark.setAttribute('disabled', 'true');
      }
    }

    /**
     * Initialize Fullscreen Mode Toggle
     */
    initFullscreen() {
      const btn = elements.btnFullscreen;
      const iconEnter = elements.fullscreenIconEnter;
      const iconExit = elements.fullscreenIconExit;

      if (!btn) return;

      const updateFullscreenUI = () => {
        const isFullscreen = Boolean(
          document.fullscreenElement ||
          document.webkitFullscreenElement ||
          document.mozFullScreenElement ||
          document.msFullscreenElement
        );

        if (isFullscreen) {
          iconEnter.classList.add('hidden');
          iconExit.classList.remove('hidden');
          btn.setAttribute('data-tooltip', 'Exit Fullscreen (F11)');
          btn.setAttribute('aria-label', 'Exit Fullscreen');
          btn.classList.add('active');
        } else {
          iconEnter.classList.remove('hidden');
          iconExit.classList.add('hidden');
          btn.setAttribute('data-tooltip', 'Toggle Fullscreen (F11)');
          btn.setAttribute('aria-label', 'Toggle Fullscreen');
          btn.classList.remove('active');
        }
      };

      const toggleFullscreen = async () => {
        try {
          if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            if (document.documentElement.requestFullscreen) {
              await document.documentElement.requestFullscreen();
            } else if (document.documentElement.webkitRequestFullscreen) {
              await document.documentElement.webkitRequestFullscreen();
            }
          } else {
            if (document.exitFullscreen) {
              await document.exitFullscreen();
            } else if (document.webkitExitFullscreen) {
              await document.webkitExitFullscreen();
            }
          }
        } catch (err) {
          console.warn('Fullscreen request failed:', err);
          this.showToast('Fullscreen mode not permitted by browser permissions', 'info');
        }
      };

      btn.addEventListener('click', toggleFullscreen);

      document.addEventListener('fullscreenchange', updateFullscreenUI);
      document.addEventListener('webkitfullscreenchange', updateFullscreenUI);
      document.addEventListener('mozfullscreenchange', updateFullscreenUI);
    }

    /**
     * Formatting Sub-Toolbar Buttons
     */
    initFormattingToolbar() {
      const ed = this.editor;

      elements.fmtBold.addEventListener('click', () => ed.wrapSelection('**', '**', 'bold text'));
      elements.fmtItalic.addEventListener('click', () => ed.wrapSelection('*', '*', 'italic text'));
      elements.fmtStrike.addEventListener('click', () => ed.wrapSelection('~~', '~~', 'strikethrough text'));
      elements.fmtH1.addEventListener('click', () => ed.insertLinePrefix('# '));
      elements.fmtH2.addEventListener('click', () => ed.insertLinePrefix('## '));
      elements.fmtH3.addEventListener('click', () => ed.insertLinePrefix('### '));
      elements.fmtCode.addEventListener('click', () => ed.wrapSelection('`', '`', 'code'));
      elements.fmtCodeblock.addEventListener('click', () => ed.insertCodeBlock('javascript'));
      elements.fmtQuote.addEventListener('click', () => ed.insertLinePrefix('> '));
      elements.fmtUl.addEventListener('click', () => ed.insertLinePrefix('- '));
      elements.fmtOl.addEventListener('click', () => ed.insertLinePrefix('1. '));
      elements.fmtTask.addEventListener('click', () => ed.insertLinePrefix('- [ ] '));
      elements.fmtLink.addEventListener('click', () => ed.insertLink());
      elements.fmtImage.addEventListener('click', () => ed.insertImage());
      elements.fmtTable.addEventListener('click', () => elements.tableDialog.showModal());
      elements.fmtHr.addEventListener('click', () => {
        const ta = elements.editorTextarea;
        ed.executeReplacement(ta.selectionStart, ta.selectionEnd, '\n---\n\n');
      });
      if (elements.fmtPagebreak) {
        elements.fmtPagebreak.addEventListener('click', () => ed.insertPageBreak());
      }
    }

    /**
     * Dialog initialization
     */
    initDialogs() {
      // Shortcuts dialog
      elements.btnHelp.addEventListener('click', () => elements.shortcutsDialog.showModal());

      // Close buttons on all dialogs
      document.querySelectorAll('.close-dialog').forEach(btn => {
        btn.addEventListener('click', () => {
          const dialog = btn.closest('dialog');
          if (dialog) dialog.close();
        });
      });

      // Close on backdrop click
      document.querySelectorAll('dialog').forEach(dialog => {
        dialog.addEventListener('click', (e) => {
          if (e.target === dialog) dialog.close();
        });
      });

      // Insert Table confirmation
      elements.btnInsertTableConfirm.addEventListener('click', () => {
        const rows = parseInt(elements.tableRowsInput.value, 10) || 3;
        const cols = parseInt(elements.tableColsInput.value, 10) || 3;
        this.editor.insertTable(rows, cols);
        elements.tableDialog.close();
      });
    }

    /**
     * Global Keyboard Shortcuts
     */
    initShortcuts() {
      window.addEventListener('keydown', (e) => {
        const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
        const ctrlOrCmd = isMac ? e.metaKey : e.ctrlKey;

        // Save: Ctrl+S / Cmd+S
        if (ctrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 's') {
          e.preventDefault();
          this.fileManager.saveFile(this.editor.getValue());
          return;
        }

        // Save As: Ctrl+Shift+S / Cmd+Shift+S
        if (ctrlOrCmd && e.shiftKey && e.key.toLowerCase() === 's') {
          e.preventDefault();
          this.fileManager.saveFileAs(this.editor.getValue());
          return;
        }

        // Open: Ctrl+O / Cmd+O
        if (ctrlOrCmd && e.key.toLowerCase() === 'o') {
          e.preventDefault();
          this.fileManager.openFile();
          return;
        }

        // New: Alt+N
        if (e.altKey && e.key.toLowerCase() === 'n') {
          e.preventDefault();
          this.fileManager.newDocument().then((created) => {
            if (created) {
              this.pmdState = null;
              this.editor.setValue('');
              this.render();
            }
          });
          return;
        }

        // Print: Ctrl+P / Cmd+P
        if (ctrlOrCmd && e.key.toLowerCase() === 'p') {
          e.preventDefault();
          this.pdfExporter.exportNativePrint();
          return;
        }

        // Bold: Ctrl+B / Cmd+B
        if (ctrlOrCmd && e.key.toLowerCase() === 'b') {
          e.preventDefault();
          this.editor.wrapSelection('**', '**', 'bold text');
          return;
        }

        // Italic: Ctrl+I / Cmd+I
        if (ctrlOrCmd && e.key.toLowerCase() === 'i') {
          e.preventDefault();
          this.editor.wrapSelection('*', '*', 'italic text');
          return;
        }

        // Link: Ctrl+K / Cmd+K
        if (ctrlOrCmd && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          this.editor.insertLink();
          return;
        }

        // Fullscreen: F11
        if (e.key === 'F11') {
          e.preventDefault();
          if (elements.btnFullscreen) {
            elements.btnFullscreen.click();
          }
          return;
        }
      });
    }
  }

  // Initialize on DOM load
  window.addEventListener('DOMContentLoaded', () => {
    window.app = new App();
  });
})();

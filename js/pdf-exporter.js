/**
 * PDF Exporter Module
 * Provides two high-quality export methods:
 * 1. Direct Client-side PDF Generation (per-page DOM pagination + html2pdf.js)
 * 2. Native Browser Print to PDF (window.print() with @media print CSS)
 */

(function() {
  'use strict';

  const A4_MARGIN_MM = 15;
  const A4_INNER_WIDTH_MM = 180;  // 210mm - 2 * 15mm
  const A4_INNER_HEIGHT_MM = 267; // 297mm - 2 * 15mm
  const PAGE_SAFETY_BUFFER_PX = 32;
  const CANVAS_BOTTOM_CUSHION_PX = 16;
  const MIN_HEADING_TAIL_PX = 64;
  const STYLE_ELEMENT_ID = 'novamd-pdf-export-styles';

  /**
   * Self-contained light-mode CSS injected into both the measurement stage
   * and html2canvas's cloned iframe document so PDF rendering never depends
   * on external stylesheet resolution or active editor theme.
   */
  const PDF_EXPORT_CSS = `
    .pdf-export-page,
    .pdf-export-page *,
    .pdf-export-page *::before,
    .pdf-export-page *::after {
      box-sizing: border-box !important;
      margin: 0;
      padding: 0;
    }

    .pdf-export-page {
      display: flow-root !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      background-color: #ffffff !important;
      color: #111111 !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
      font-size: 13px !important;
      line-height: 1.55 !important;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
    }

    .pdf-export-page * {
      max-width: 100% !important;
    }

    .pdf-export-page > *:first-child {
      margin-top: 0 !important;
    }

    .pdf-export-page > *:last-child {
      margin-bottom: 0 !important;
    }

    .pdf-export-page h1,
    .pdf-export-page h2,
    .pdf-export-page h3,
    .pdf-export-page h4,
    .pdf-export-page h5,
    .pdf-export-page h6 {
      color: #000000 !important;
      font-weight: 600 !important;
      line-height: 1.25 !important;
      margin-top: 1.35em !important;
      margin-bottom: 0.65em !important;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
    }

    .pdf-export-page h1 {
      font-size: 24px !important;
      border-bottom: 2px solid #e2e8f0 !important;
      padding-bottom: 0.3em !important;
    }

    .pdf-export-page h2 {
      font-size: 19px !important;
      border-bottom: 1px solid #e2e8f0 !important;
      padding-bottom: 0.25em !important;
    }

    .pdf-export-page h3 {
      font-size: 16px !important;
    }

    .pdf-export-page h4 {
      font-size: 14px !important;
    }

    .pdf-export-page h5 {
      font-size: 13px !important;
    }

    .pdf-export-page h6 {
      font-size: 12px !important;
      color: #475569 !important;
    }

    .pdf-export-page p {
      margin-top: 0 !important;
      margin-bottom: 0.85em !important;
      color: #111111 !important;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
      white-space: normal !important;
    }

    .pdf-export-page strong {
      font-weight: 600 !important;
      color: #000000 !important;
    }

    .pdf-export-page em {
      font-style: italic !important;
    }

    .pdf-export-page del {
      color: #64748b !important;
    }

    .pdf-export-page a {
      color: #2563eb !important;
      text-decoration: none !important;
      font-weight: 500 !important;
    }

    .pdf-export-page kbd,
    .pdf-export-page .kbd {
      display: inline-block !important;
      padding: 2px 6px !important;
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace !important;
      font-size: 11px !important;
      background-color: #f1f5f9 !important;
      border: 1px solid #cbd5e1 !important;
      border-radius: 4px !important;
      color: #0f172a !important;
    }

    .pdf-export-page hr {
      height: 2px !important;
      padding: 0 !important;
      margin: 16px 0 !important;
      background-color: #e2e8f0 !important;
      border: 0 !important;
    }

    .pdf-export-page ul,
    .pdf-export-page ol {
      margin-top: 0 !important;
      margin-bottom: 0.85em !important;
      padding-left: 1.75em !important;
      color: #111111 !important;
    }

    .pdf-export-page ul {
      list-style-type: disc !important;
    }

    .pdf-export-page ol {
      list-style-type: decimal !important;
    }

    .pdf-export-page li {
      margin-top: 0.25em !important;
      margin-bottom: 0.25em !important;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
      white-space: normal !important;
    }

    .pdf-export-page li > p {
      margin-top: 0.4em !important;
      margin-bottom: 0.4em !important;
    }

    .pdf-export-page li > ul,
    .pdf-export-page li > ol {
      margin-top: 0.25em !important;
      margin-bottom: 0 !important;
    }

    .pdf-export-page .pdf-list-continuation {
      padding-left: 1.75em !important;
    }

    .pdf-export-page .pdf-li-continuation {
      list-style: none !important;
      list-style-type: none !important;
    }

    .pdf-export-page .contains-task-list,
    .pdf-export-page li.task-list-item {
      list-style: none !important;
      list-style-type: none !important;
      padding-left: 0 !important;
      margin-left: 0 !important;
    }

    .pdf-export-page li.task-list-item {
      display: block !important;
      position: relative !important;
      padding-left: 24px !important;
      margin-top: 0.35em !important;
      margin-bottom: 0.35em !important;
    }

    .pdf-export-page .task-list-item-checkbox {
      position: absolute !important;
      left: 0 !important;
      top: 2px !important;
      margin: 0 !important;
      width: 14px !important;
      height: 14px !important;
      accent-color: #2563eb !important;
    }

    .pdf-export-page blockquote {
      margin: 0 0 0.9em 0 !important;
      padding: 8px 14px !important;
      color: #334155 !important;
      border-left: 4px solid #2563eb !important;
      background-color: #f8fafc !important;
      border-radius: 0 6px 6px 0 !important;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
    }

    .pdf-export-page blockquote > :last-child {
      margin-bottom: 0 !important;
    }

    .pdf-export-page .markdown-alert {
      padding: 8px 12px !important;
      margin: 0 0 0.9em 0 !important;
      border-left: 4px solid #2563eb !important;
      border-radius: 0 6px 6px 0 !important;
      background-color: #f8fafc !important;
    }

    .pdf-export-page .markdown-alert-title {
      display: flex !important;
      align-items: center !important;
      gap: 6px !important;
      font-weight: 600 !important;
      font-size: 12px !important;
      margin-bottom: 4px !important;
      text-transform: capitalize !important;
    }

    .pdf-export-page .markdown-alert-title svg {
      width: 15px !important;
      height: 15px !important;
      fill: currentColor !important;
      flex-shrink: 0 !important;
    }

    .pdf-export-page .markdown-alert-content > :last-child {
      margin-bottom: 0 !important;
    }

    .pdf-export-page .markdown-alert-note {
      border-left-color: #0969da !important;
      background-color: #f0f7ff !important;
    }
    .pdf-export-page .markdown-alert-note .markdown-alert-title {
      color: #0969da !important;
    }

    .pdf-export-page .markdown-alert-tip {
      border-left-color: #1a7f37 !important;
      background-color: #f0fff4 !important;
    }
    .pdf-export-page .markdown-alert-tip .markdown-alert-title {
      color: #1a7f37 !important;
    }

    .pdf-export-page .markdown-alert-important {
      border-left-color: #8250df !important;
      background-color: #faf5ff !important;
    }
    .pdf-export-page .markdown-alert-important .markdown-alert-title {
      color: #8250df !important;
    }

    .pdf-export-page .markdown-alert-warning {
      border-left-color: #9a6700 !important;
      background-color: #fffbeb !important;
    }
    .pdf-export-page .markdown-alert-warning .markdown-alert-title {
      color: #9a6700 !important;
    }

    .pdf-export-page .markdown-alert-caution {
      border-left-color: #cf222e !important;
      background-color: #fef2f2 !important;
    }
    .pdf-export-page .markdown-alert-caution .markdown-alert-title {
      color: #cf222e !important;
    }

    .pdf-export-page table {
      width: 100% !important;
      max-width: 100% !important;
      border-spacing: 0 !important;
      border-collapse: collapse !important;
      display: table !important;
      margin: 0.9em 0 !important;
      font-size: 11.5px !important;
      line-height: 1.45 !important;
      border: 1px solid #cbd5e1 !important;
      background-color: #ffffff !important;
    }

    .pdf-export-page table th,
    .pdf-export-page table td {
      border: 1px solid #cbd5e1 !important;
      padding: 6px 9px !important;
      vertical-align: top !important;
      text-align: left !important;
      word-break: normal !important;
      overflow-wrap: break-word !important;
      color: #111111 !important;
    }

    .pdf-export-page table th {
      background-color: #f1f5f9 !important;
      font-weight: 600 !important;
      color: #0f172a !important;
    }

    .pdf-export-page table tbody tr:nth-child(2n) {
      background-color: #f8fafc !important;
    }

    .pdf-export-page code {
      display: inline-block !important;
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace !important;
      background-color: #f1f5f9 !important;
      border: 1px solid #e2e8f0 !important;
      padding: 1px 5px !important;
      margin: 0 1px !important;
      border-radius: 4px !important;
      font-size: 85% !important;
      white-space: normal !important;
      overflow-wrap: anywhere !important;
      word-break: break-word !important;
      vertical-align: baseline !important;
      max-width: 100% !important;
      color: #0f172a !important;
    }

    .pdf-export-page .code-block-wrapper {
      margin: 0 0 0.9em 0 !important;
      border-radius: 6px !important;
      border: 1px solid #e2e8f0 !important;
      background-color: #f8fafc !important;
      overflow: hidden !important;
    }

    .pdf-export-page .code-block-header {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      background-color: #f1f5f9 !important;
      border-bottom: 1px solid #e2e8f0 !important;
      color: #475569 !important;
      padding: 4px 10px !important;
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace !important;
      font-size: 11px !important;
    }

    .pdf-export-page pre {
      white-space: pre-wrap !important;
      word-break: break-word !important;
      overflow-wrap: anywhere !important;
      overflow: visible !important;
      background-color: #f8fafc !important;
      border: 1px solid #e2e8f0 !important;
      padding: 10px 12px !important;
      border-radius: 6px !important;
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace !important;
      font-size: 11px !important;
      line-height: 1.5 !important;
      margin: 0 0 0.9em 0 !important;
      color: #1e293b !important;
    }

    .pdf-export-page .code-block-wrapper pre {
      margin: 0 !important;
      border: none !important;
      border-radius: 0 !important;
    }

    .pdf-export-page pre code {
      display: block !important;
      background-color: transparent !important;
      border: none !important;
      padding: 0 !important;
      margin: 0 !important;
      font-size: 100% !important;
      white-space: pre-wrap !important;
      word-break: break-word !important;
      overflow-wrap: anywhere !important;
      color: #1e293b !important;
    }

    .pdf-export-page img {
      max-width: 100% !important;
      height: auto !important;
      border-radius: 6px !important;
      border: 1px solid #e2e8f0 !important;
    }

    .pdf-export-page figure {
      margin: 12px 0 !important;
      text-align: center !important;
    }

    .pdf-export-page figcaption {
      font-size: 11px !important;
      color: #64748b !important;
      margin-top: 5px !important;
    }

    .pdf-export-page .pmd-directive {
      padding: 8px 12px !important;
      margin: 0 0 0.9em 0 !important;
      border-left: 4px solid #2e6e5a !important;
      background-color: #f4f8f6 !important;
      border-radius: 0 6px 6px 0 !important;
    }

    .pdf-export-page .pmd-directive.pmd-dir-contents {
      border-left: none !important;
      background-color: transparent !important;
      padding: 0 !important;
    }

    .pdf-export-page .pmd-directive-title {
      font-weight: 700 !important;
      font-size: 11px !important;
      letter-spacing: 0.04em !important;
      margin-bottom: 4px !important;
      color: #2e6e5a !important;
    }

    .pdf-export-page mark.pmd-mark {
      background-color: #ffe98a !important;
      color: #111111 !important;
      padding: 0 2px !important;
    }

    .pdf-export-page input.pmd-field {
      border: none !important;
      border-bottom: 1px solid #475569 !important;
      background: transparent !important;
      font-size: inherit !important;
      color: #1a4f8b !important;
      padding: 0 3px !important;
      min-width: 110px !important;
    }

    .pdf-export-page .pmd-align-left { text-align: left !important; }
    .pdf-export-page .pmd-align-center { text-align: center !important; }
    .pdf-export-page .pmd-align-right { text-align: right !important; }

    .pdf-export-page table caption {
      caption-side: bottom !important;
      font-size: 11px !important;
      font-style: italic !important;
      color: #475569 !important;
      padding-top: 4px !important;
    }

    .pdf-export-page table caption.pmd-caption-top {
      caption-side: top !important;
      padding-top: 0 !important;
      padding-bottom: 4px !important;
    }

    .pdf-export-page .pmd-comments-section {
      margin-top: 1.5em !important;
      padding-top: 0.8em !important;
      border-top: 1px solid #cbd5e1 !important;
      font-size: 11.5px !important;
    }

    .pdf-export-page .pmd-comment {
      margin-bottom: 8px !important;
      padding: 6px 10px !important;
      background: #f8fafc !important;
      border: 1px solid #e2e8f0 !important;
      border-radius: 4px !important;
    }

    .pdf-export-page .page-break,
    .pdf-export-page .html2pdf__page-break {
      display: none !important;
    }

    /* Light-mode Highlight.js tokens (mirrors vendor/highlight-github.min.css) */
    .pdf-export-page .hljs { color: #24292e !important; background: #f8fafc !important; }
    .pdf-export-page .hljs-doctag,
    .pdf-export-page .hljs-keyword,
    .pdf-export-page .hljs-meta .hljs-keyword,
    .pdf-export-page .hljs-template-tag,
    .pdf-export-page .hljs-template-variable,
    .pdf-export-page .hljs-type,
    .pdf-export-page .hljs-variable.language_ { color: #d73a49 !important; }
    .pdf-export-page .hljs-title,
    .pdf-export-page .hljs-title.class_,
    .pdf-export-page .hljs-title.class_.inherited__,
    .pdf-export-page .hljs-title.function_ { color: #6f42c1 !important; }
    .pdf-export-page .hljs-attr,
    .pdf-export-page .hljs-attribute,
    .pdf-export-page .hljs-literal,
    .pdf-export-page .hljs-meta,
    .pdf-export-page .hljs-number,
    .pdf-export-page .hljs-operator,
    .pdf-export-page .hljs-selector-attr,
    .pdf-export-page .hljs-selector-class,
    .pdf-export-page .hljs-selector-id,
    .pdf-export-page .hljs-variable { color: #005cc5 !important; }
    .pdf-export-page .hljs-meta .hljs-string,
    .pdf-export-page .hljs-regexp,
    .pdf-export-page .hljs-string { color: #032f62 !important; }
    .pdf-export-page .hljs-built_in,
    .pdf-export-page .hljs-symbol { color: #e36209 !important; }
    .pdf-export-page .hljs-code,
    .pdf-export-page .hljs-comment,
    .pdf-export-page .hljs-formula { color: #6a737d !important; }
    .pdf-export-page .hljs-name,
    .pdf-export-page .hljs-quote,
    .pdf-export-page .hljs-selector-pseudo,
    .pdf-export-page .hljs-selector-tag { color: #22863a !important; }
    .pdf-export-page .hljs-subst { color: #24292e !important; }
    .pdf-export-page .hljs-section { color: #005cc5 !important; font-weight: 700 !important; }
    .pdf-export-page .hljs-bullet { color: #735c0f !important; }
    .pdf-export-page .hljs-emphasis { color: #24292e !important; font-style: italic !important; }
    .pdf-export-page .hljs-strong { color: #24292e !important; font-weight: 700 !important; }
    .pdf-export-page .hljs-addition { color: #22863a !important; background-color: #f0fff4 !important; }
    .pdf-export-page .hljs-deletion { color: #b31d28 !important; background-color: #ffeef0 !important; }
  `;

  const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  const CONTAINER_BLOCK_TAGS = new Set(['P', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'DIV']);

  function isHeading(el) {
    return el && el.nodeType === Node.ELEMENT_NODE && HEADING_TAGS.has(el.tagName);
  }

  function isManualPageBreak(el) {
    return (
      el &&
      el.nodeType === Node.ELEMENT_NODE &&
      (el.classList.contains('page-break') || el.classList.contains('html2pdf__page-break'))
    );
  }

  function isWhitespaceText(node) {
    return node.nodeType === Node.TEXT_NODE && !node.nodeValue.trim();
  }

  function isCodeBlock(el) {
    return (
      el &&
      el.nodeType === Node.ELEMENT_NODE &&
      (el.tagName === 'PRE' || el.classList.contains('code-block-wrapper'))
    );
  }

  function isContainerBlock(el) {
    return (
      el &&
      el.nodeType === Node.ELEMENT_NODE &&
      (el.tagName === 'BLOCKQUOTE' || el.classList.contains('markdown-alert'))
    );
  }

  /**
   * Split syntax-highlighted HTML into independently balanced lines so
   * multi-line <span class="hljs-..."> tokens remain valid when chunked across pages.
   * @param {string} html
   * @returns {string[]}
   */
  function splitHighlightedHtmlLines(html) {
    const rawLines = html.split('\n');
    const result = [];
    const openTags = [];

    for (let i = 0; i < rawLines.length; i++) {
      const prefix = openTags.map(t => t.openTag).join('');
      const line = rawLines[i];

      // Update open-tag stack by scanning HTML tags within this line
      const tagRegex = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g;
      let match;
      while ((match = tagRegex.exec(line)) !== null) {
        const isClosing = match[1] === '/';
        const tagName = match[2].toLowerCase();
        const attrs = match[3] || '';
        const isSelfClosing = attrs.trim().endsWith('/') || tagName === 'br' || tagName === 'img';

        if (isSelfClosing) continue;
        if (isClosing) {
          for (let k = openTags.length - 1; k >= 0; k--) {
            if (openTags[k].tagName === tagName) {
              openTags.splice(k, 1);
              break;
            }
          }
        } else {
          openTags.push({ tagName, openTag: match[0] });
        }
      }

      const suffix = openTags
        .slice()
        .reverse()
        .map(t => `</${t.tagName}>`)
        .join('');

      result.push(prefix + line + suffix);
    }

    return result;
  }

  /**
   * Wait for all <img> elements in a DOM subtree to settle (load or error)
   * with a bounded timeout so offline/broken URLs never stall export.
   */
  function waitForImages(root, timeoutMs = 3000) {
    const imgs = Array.from(root.querySelectorAll('img'));
    const pending = imgs.filter(img => !img.complete);
    if (pending.length === 0) return Promise.resolve();

    return new Promise((resolve) => {
      let remaining = pending.length;
      const done = () => {
        remaining -= 1;
        if (remaining <= 0) resolve();
      };
      const timer = setTimeout(resolve, timeoutMs);
      pending.forEach(img => {
        const finish = () => {
          img.removeEventListener('load', finish);
          img.removeEventListener('error', finish);
          done();
          if (remaining <= 0) clearTimeout(timer);
        };
        img.addEventListener('load', finish);
        img.addEventListener('error', finish);
      });
    });
  }

  /**
   * Prepare an isolated copy of the preview DOM with synced task checkboxes,
   * stripped interactive UI chrome, and safe inline-code wrapping.
   */
  async function prepareExportSource(sourceElement) {
    const workRoot = document.createElement('div');
    workRoot.innerHTML = sourceElement.innerHTML;

    // Sync live checkbox states (DOM property vs serialized HTML attribute)
    const srcCheckboxes = sourceElement.querySelectorAll('input[type="checkbox"]');
    const dstCheckboxes = workRoot.querySelectorAll('input[type="checkbox"]');
    srcCheckboxes.forEach((srcChk, idx) => {
      const dstChk = dstCheckboxes[idx];
      if (!dstChk) return;
      dstChk.checked = srcChk.checked;
      if (srcChk.checked) {
        dstChk.setAttribute('checked', 'checked');
      } else {
        dstChk.removeAttribute('checked');
      }
    });

    // Remove copy buttons from code block headers
    workRoot.querySelectorAll('.copy-code-btn').forEach(el => el.remove());

    await waitForImages(workRoot);
    return workRoot;
  }

  /**
   * Ensure PDF_EXPORT_CSS is mounted in the document head during export.
   */
  function mountPdfStyles(doc) {
    let styleEl = doc.getElementById(STYLE_ELEMENT_ID);
    let created = false;
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = STYLE_ELEMENT_ID;
      styleEl.textContent = PDF_EXPORT_CSS;
      doc.head.appendChild(styleEl);
      created = true;
    }
    return () => {
      if (created && styleEl.parentNode) {
        styleEl.parentNode.removeChild(styleEl);
      }
    };
  }

  /**
   * Helper to render an oversized <canvas> into one or more PDF pages if a single
   * unbreakable element still exceeds A4 printable height.
   */
  function addCanvasToPdf(pdf, canvas, addNewPageFirst) {
    const maxSliceH = Math.floor(canvas.width * (A4_INNER_HEIGHT_MM / A4_INNER_WIDTH_MM));
    if (canvas.height <= maxSliceH) {
      if (addNewPageFirst) pdf.addPage();
      const imgH = (canvas.height / canvas.width) * A4_INNER_WIDTH_MM;
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.98),
        'JPEG',
        A4_MARGIN_MM,
        A4_MARGIN_MM,
        A4_INNER_WIDTH_MM,
        imgH
      );
      return;
    }

    const totalSlices = Math.ceil(canvas.height / maxSliceH);
    const sliceCanvas = document.createElement('canvas');
    const ctx = sliceCanvas.getContext('2d');
    sliceCanvas.width = canvas.width;

    for (let s = 0; s < totalSlices; s++) {
      const sy = s * maxSliceH;
      const sh = Math.min(maxSliceH, canvas.height - sy);
      if (sh <= 0) break;

      sliceCanvas.height = sh;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sh);
      ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);

      if (addNewPageFirst || s > 0) pdf.addPage();
      const sliceImgH = (sh / canvas.width) * A4_INNER_WIDTH_MM;
      pdf.addImage(
        sliceCanvas.toDataURL('image/jpeg', 0.98),
        'JPEG',
        A4_MARGIN_MM,
        A4_MARGIN_MM,
        A4_INNER_WIDTH_MM,
        sliceImgH
      );
    }
  }

  /**
   * Off-screen A4 DOM paginator that splits content cleanly between blocks,
   * table rows, list items, code lines, and words — never slicing lines across pages.
   */
  class PdfPaginator {
    constructor(stage) {
      this.stage = stage;
      this.pageWidthPx = stage.getBoundingClientRect().width || 680;
      this.pageHeightPx = Math.floor(this.pageWidthPx * (A4_INNER_HEIGHT_MM / A4_INNER_WIDTH_MM));
      this.maxContentHeight = Math.max(200, this.pageHeightPx - PAGE_SAFETY_BUFFER_PX);
      this.pages = [];
      this.currentPage = null;
      this.createPage();
    }

    createPage() {
      const page = document.createElement('div');
      page.className = 'pdf-export-page';
      this.stage.appendChild(page);
      this.pages.push(page);
      this.currentPage = page;
      return page;
    }

    getHeight(page = this.currentPage) {
      return Math.ceil(page.getBoundingClientRect().height);
    }

    fits(page = this.currentPage) {
      return this.getHeight(page) <= this.maxContentHeight;
    }

    isPageEmpty(page = this.currentPage) {
      return page.childNodes.length === 0;
    }

    /**
     * Start a new page, pulling any trailing orphan heading(s) from the previous
     * page onto the new page unless this was triggered by an explicit break.
     */
    startNewPage(pullOrphanHeadings = true) {
      const prevPage = this.currentPage;
      const newPage = this.createPage();

      if (pullOrphanHeadings && prevPage && prevPage.children.length > 1) {
        const orphanHeadings = [];
        while (prevPage.children.length > 1) {
          const last = prevPage.lastElementChild;
          if (!isHeading(last)) break;
          prevPage.removeChild(last);
          orphanHeadings.unshift(last);
        }
        orphanHeadings.forEach(h => newPage.appendChild(h));
      }

      return newPage;
    }

    paginateNodes(nodes) {
      const list = Array.from(nodes);
      for (const node of list) {
        if (isWhitespaceText(node)) continue;

        if (node.nodeType === Node.TEXT_NODE) {
          const wrapper = document.createElement('p');
          wrapper.textContent = node.nodeValue;
          this.appendBlock(wrapper);
          continue;
        }

        if (node.nodeType !== Node.ELEMENT_NODE) continue;

        if (isManualPageBreak(node)) {
          if (!this.isPageEmpty()) {
            this.startNewPage(false);
          }
          continue;
        }

        if (isHeading(node)) {
          this.appendHeading(node);
        } else if (node.tagName === 'TABLE') {
          this.appendTable(node);
        } else if (node.tagName === 'UL' || node.tagName === 'OL') {
          this.appendList(node);
        } else if (isCodeBlock(node)) {
          this.appendCodeBlock(node);
        } else if (isContainerBlock(node)) {
          this.appendContainerBlock(node);
        } else if (node.tagName === 'P') {
          this.appendParagraph(node);
        } else {
          this.appendBlock(node);
        }
      }
    }

    appendHeading(el) {
      this.currentPage.appendChild(el);
      const remaining = this.maxContentHeight - this.getHeight();
      if (!this.fits() || (remaining < MIN_HEADING_TAIL_PX && this.currentPage.children.length > 1)) {
        this.currentPage.removeChild(el);
        if (!this.isPageEmpty()) {
          this.startNewPage(true);
        }
        this.currentPage.appendChild(el);
      }
    }

    /**
     * Measure natural column widths on a temporary table so split table chunks
     * share identical aligned columns across page boundaries.
     */
    buildFixedTableColgroup(table) {
      const tempPage = document.createElement('div');
      tempPage.className = 'pdf-export-page';
      const clone = table.cloneNode(true);
      clone.style.tableLayout = 'auto';
      tempPage.appendChild(clone);
      this.stage.appendChild(tempPage);

      let colgroup = null;
      try {
        const firstRow =
          clone.querySelector('thead tr:first-child') ||
          clone.querySelector('tbody tr:first-child') ||
          clone.querySelector('tr:first-child');

        if (firstRow && firstRow.children.length > 0) {
          const cells = Array.from(firstRow.children);
          if (cells.every(cell => cell.colSpan === 1)) {
            const widths = cells.map(cell => cell.getBoundingClientRect().width);
            const totalW = widths.reduce((sum, w) => sum + w, 0);
            if (totalW > 0) {
              colgroup = document.createElement('colgroup');
              widths.forEach(w => {
                const col = document.createElement('col');
                col.style.width = `${((w / totalW) * 100).toFixed(2)}%`;
                colgroup.appendChild(col);
              });
            }
          }
        }
      } finally {
        this.stage.removeChild(tempPage);
      }

      return colgroup;
    }

    createTableChunk(sourceTable, colgroupTemplate, theadTemplate) {
      const chunk = sourceTable.cloneNode(false);
      if (colgroupTemplate) {
        chunk.appendChild(colgroupTemplate.cloneNode(true));
        chunk.style.tableLayout = 'fixed';
      }
      if (theadTemplate) {
        chunk.appendChild(theadTemplate.cloneNode(true));
      }
      const tbody = document.createElement('tbody');
      chunk.appendChild(tbody);
      return { chunk, tbody };
    }

    appendTable(table) {
      this.currentPage.appendChild(table);
      if (this.fits()) return;
      this.currentPage.removeChild(table);

      const thead = table.querySelector('thead');
      const tfoot = table.querySelector('tfoot');
      const bodyRows = [];

      Array.from(table.children).forEach(child => {
        if (child.tagName === 'TBODY') {
          Array.from(child.children).forEach(tr => {
            if (tr.tagName === 'TR') bodyRows.push(tr);
          });
        } else if (child.tagName === 'TR') {
          bodyRows.push(child);
        }
      });

      if (bodyRows.length === 0) {
        if (!this.isPageEmpty()) this.startNewPage(true);
        this.currentPage.appendChild(table);
        return;
      }

      const colgroup = this.buildFixedTableColgroup(table);
      let { chunk: chunkTable, tbody: chunkTbody } = this.createTableChunk(table, colgroup, thead);
      this.currentPage.appendChild(chunkTable);

      for (const tr of bodyRows) {
        chunkTbody.appendChild(tr);
        if (this.fits()) continue;

        chunkTbody.removeChild(tr);

        if (chunkTbody.children.length === 0) {
          this.currentPage.removeChild(chunkTable);
          if (!this.isPageEmpty()) {
            this.startNewPage(true);
            ({ chunk: chunkTable, tbody: chunkTbody } = this.createTableChunk(table, colgroup, thead));
            this.currentPage.appendChild(chunkTable);
          } else {
            // Single oversized row on an otherwise empty page: keep it on its own page
            this.currentPage.appendChild(chunkTable);
          }
          chunkTbody.appendChild(tr);
        } else {
          this.startNewPage(true);
          ({ chunk: chunkTable, tbody: chunkTbody } = this.createTableChunk(table, colgroup, thead));
          this.currentPage.appendChild(chunkTable);
          chunkTbody.appendChild(tr);
        }
      }

      if (tfoot) {
        chunkTable.appendChild(tfoot);
        if (!this.fits() && chunkTbody.children.length > 0) {
          chunkTable.removeChild(tfoot);
          this.startNewPage(true);
          const { chunk: tailTable } = this.createTableChunk(table, colgroup, thead);
          tailTable.appendChild(tfoot);
          this.currentPage.appendChild(tailTable);
        }
      }
    }

    createListChunk(sourceList, olIndex, isContinuation = false) {
      const list = sourceList.cloneNode(false);
      if (isContinuation) {
        list.classList.add('pdf-list-continuation');
      }
      if (list.tagName === 'OL') {
        list.setAttribute('start', String(olIndex));
      }
      return list;
    }

    appendList(list) {
      this.currentPage.appendChild(list);
      if (this.fits()) return;
      this.currentPage.removeChild(list);

      const items = Array.from(list.children).filter(c => c.tagName === 'LI');
      if (items.length === 0) {
        if (!this.isPageEmpty()) this.startNewPage(true);
        this.currentPage.appendChild(list);
        return;
      }

      let olIndex = list.tagName === 'OL' ? parseInt(list.getAttribute('start') || '1', 10) : 1;
      let chunkList = this.createListChunk(list, olIndex);
      this.currentPage.appendChild(chunkList);

      for (const li of items) {
        if (list.tagName === 'OL') {
          li.setAttribute('value', String(olIndex));
        }

        chunkList.appendChild(li);
        if (this.fits()) {
          olIndex += 1;
          continue;
        }

        chunkList.removeChild(li);

        if (chunkList.children.length === 0) {
          this.currentPage.removeChild(chunkList);
          if (!this.isPageEmpty()) {
            this.startNewPage(true);
            chunkList = this.createListChunk(list, olIndex);
            this.currentPage.appendChild(chunkList);
            chunkList.appendChild(li);
            if (!this.fits()) {
              chunkList.removeChild(li);
              this.currentPage.removeChild(chunkList);
              chunkList = this.splitOversizedListItem(list, li, olIndex);
            }
          } else {
            chunkList = this.splitOversizedListItem(list, li, olIndex);
          }
        } else {
          this.startNewPage(true);
          chunkList = this.createListChunk(list, olIndex);
          this.currentPage.appendChild(chunkList);
          chunkList.appendChild(li);
          if (!this.fits()) {
            chunkList.removeChild(li);
            this.currentPage.removeChild(chunkList);
            chunkList = this.splitOversizedListItem(list, li, olIndex);
          }
        }

        olIndex += 1;
      }

      if (chunkList && chunkList.children.length === 0 && chunkList.parentNode) {
        chunkList.parentNode.removeChild(chunkList);
      }
    }

    /**
     * Split a single <li> whose content exceeds a full page either by its inner
     * block children (paragraphs, nested lists, code blocks) or at word boundaries.
     */
    splitOversizedListItem(sourceList, li, olIndex) {
      const hasBlockChildren = Array.from(li.children).some(c => CONTAINER_BLOCK_TAGS.has(c.tagName));
      let activeList = this.createListChunk(sourceList, olIndex);
      this.currentPage.appendChild(activeList);

      if (hasBlockChildren) {
        let activeLi = li.cloneNode(false);
        if (sourceList.tagName === 'OL') activeLi.setAttribute('value', String(olIndex));
        activeList.appendChild(activeLi);

        for (const child of Array.from(li.childNodes)) {
          if (isWhitespaceText(child)) continue;
          activeLi.appendChild(child);
          if (this.fits()) continue;

          activeLi.removeChild(child);
          if (activeLi.childNodes.length === 0) {
            activeList.removeChild(activeLi);
            if (activeList.children.length === 0 && activeList.parentNode) {
              activeList.parentNode.removeChild(activeList);
            }
            if (!this.isPageEmpty()) {
              this.startNewPage(true);
              activeList = this.createListChunk(sourceList, olIndex, true);
              this.currentPage.appendChild(activeList);
            } else {
              activeList = this.createListChunk(sourceList, olIndex, true);
              this.currentPage.appendChild(activeList);
            }
            activeLi = li.cloneNode(false);
            activeLi.classList.add('pdf-li-continuation');
            activeList.appendChild(activeLi);
            activeLi.appendChild(child);
          } else {
            this.startNewPage(true);
            activeList = this.createListChunk(sourceList, olIndex, true);
            this.currentPage.appendChild(activeList);
            activeLi = li.cloneNode(false);
            activeLi.classList.add('pdf-li-continuation');
            activeList.appendChild(activeLi);
            activeLi.appendChild(child);
          }
        }
      } else {
        // Fallback: split oversized plain-text <li> at word boundaries
        const text = (li.textContent || '').trim();
        const words = text.split(/\s+/);
        let firstChunk = true;
        let currentLi = li.cloneNode(false);
        if (sourceList.tagName === 'OL') currentLi.setAttribute('value', String(olIndex));
        activeList.appendChild(currentLi);

        let buffer = '';
        for (const word of words) {
          const next = buffer ? `${buffer} ${word}` : word;
          currentLi.textContent = next;
          if (this.fits()) {
            buffer = next;
            continue;
          }
          currentLi.textContent = buffer || word;
          if (!buffer) {
            buffer = '';
            continue;
          }

          this.startNewPage(true);
          activeList = this.createListChunk(sourceList, olIndex, true);
          this.currentPage.appendChild(activeList);
          currentLi = li.cloneNode(false);
          if (!firstChunk) {
            currentLi.classList.add('pdf-li-continuation');
          } else {
            currentLi.classList.add('pdf-li-continuation');
          }
          firstChunk = false;
          buffer = word;
          currentLi.textContent = buffer;
          activeList.appendChild(currentLi);
        }
      }

      // Prepare continuation list wrapper for subsequent <li> items
      const nextList = this.createListChunk(sourceList, olIndex + 1);
      this.currentPage.appendChild(nextList);
      return nextList;
    }

    appendCodeBlock(el) {
      this.currentPage.appendChild(el);
      if (this.fits()) return;
      this.currentPage.removeChild(el);

      if (!this.isPageEmpty()) {
        this.startNewPage(true);
        this.currentPage.appendChild(el);
        if (this.fits()) return;
        this.currentPage.removeChild(el);
      }

      const codeEl = el.querySelector('pre code') || el.querySelector('pre') || el;
      const lines = splitHighlightedHtmlLines(codeEl.innerHTML || '');
      if (lines.length <= 1) {
        this.currentPage.appendChild(el);
        return;
      }

      const isWrapper = el.classList.contains('code-block-wrapper');
      const header = isWrapper ? el.querySelector('.code-block-header') : null;
      const srcPre = isWrapper ? el.querySelector('pre') : el;
      const srcCode = el.querySelector('pre code');

      const buildCodeChunk = (includeHeader) => {
        if (isWrapper) {
          const wrap = el.cloneNode(false);
          if (includeHeader && header) wrap.appendChild(header.cloneNode(true));
          const pre = srcPre ? srcPre.cloneNode(false) : document.createElement('pre');
          const code = srcCode ? srcCode.cloneNode(false) : document.createElement('code');
          pre.appendChild(code);
          wrap.appendChild(pre);
          return { container: wrap, target: code };
        }
        const pre = el.cloneNode(false);
        const code = srcCode ? srcCode.cloneNode(false) : null;
        if (code) pre.appendChild(code);
        return { container: pre, target: code || pre };
      };

      let { container, target } = buildCodeChunk(true);
      this.currentPage.appendChild(container);
      let chunkLines = [];

      for (const line of lines) {
        chunkLines.push(line);
        target.innerHTML = chunkLines.join('\n');
        if (this.fits()) continue;

        chunkLines.pop();
        if (chunkLines.length === 0) {
          // Single wrapped line already overflowed empty page; keep it to avoid loop
          chunkLines.push(line);
          target.innerHTML = chunkLines.join('\n');
          this.startNewPage(true);
          ({ container, target } = buildCodeChunk(false));
          this.currentPage.appendChild(container);
          chunkLines = [];
          continue;
        }

        target.innerHTML = chunkLines.join('\n');
        this.startNewPage(true);
        ({ container, target } = buildCodeChunk(false));
        this.currentPage.appendChild(container);
        chunkLines = [line];
        target.innerHTML = line;
      }

      if (chunkLines.length === 0 && container.parentNode) {
        container.parentNode.removeChild(container);
      }
    }

    appendContainerBlock(el) {
      this.currentPage.appendChild(el);
      if (this.fits()) return;
      this.currentPage.removeChild(el);

      if (!this.isPageEmpty()) {
        this.startNewPage(true);
        this.currentPage.appendChild(el);
        if (this.fits()) return;
        this.currentPage.removeChild(el);
      }

      const isAlert = el.classList.contains('markdown-alert');
      const alertTitle = isAlert ? el.querySelector('.markdown-alert-title') : null;
      const bodyHost = isAlert ? (el.querySelector('.markdown-alert-content') || el) : el;
      const children = Array.from(bodyHost.childNodes).filter(n => !isWhitespaceText(n));

      if (children.length <= 1) {
        this.currentPage.appendChild(el);
        return;
      }

      const buildContainer = (includeTitle) => {
        const outer = el.cloneNode(false);
        if (isAlert) {
          if (includeTitle && alertTitle) outer.appendChild(alertTitle.cloneNode(true));
          const contentDiv = document.createElement('div');
          contentDiv.className = 'markdown-alert-content';
          outer.appendChild(contentDiv);
          return { outer, inner: contentDiv };
        }
        return { outer, inner: outer };
      };

      let { outer, inner } = buildContainer(true);
      this.currentPage.appendChild(outer);

      for (const child of children) {
        inner.appendChild(child);
        if (this.fits()) continue;

        inner.removeChild(child);
        if (inner.childNodes.length === 0) {
          this.currentPage.removeChild(outer);
          if (!this.isPageEmpty()) this.startNewPage(true);
          ({ outer, inner } = buildContainer(false));
          this.currentPage.appendChild(outer);
          inner.appendChild(child);
        } else {
          this.startNewPage(true);
          ({ outer, inner } = buildContainer(false));
          this.currentPage.appendChild(outer);
          inner.appendChild(child);
        }
      }
    }

    appendParagraph(p) {
      this.constrainImages(p);
      this.currentPage.appendChild(p);
      if (this.fits()) return;
      this.currentPage.removeChild(p);

      if (!this.isPageEmpty()) {
        this.startNewPage(true);
        this.currentPage.appendChild(p);
        if (this.fits()) return;
        this.currentPage.removeChild(p);
      }

      // Split oversized paragraph cleanly at word boundaries
      const text = (p.textContent || '').trim();
      const words = text.split(/\s+/);
      if (words.length <= 1 || p.querySelector('img, svg, code, a')) {
        this.currentPage.appendChild(p);
        return;
      }

      let chunk = p.cloneNode(false);
      this.currentPage.appendChild(chunk);
      let buffer = '';

      for (const word of words) {
        const next = buffer ? `${buffer} ${word}` : word;
        chunk.textContent = next;
        if (this.fits()) {
          buffer = next;
          continue;
        }
        if (buffer) {
          chunk.textContent = buffer;
          this.startNewPage(true);
          chunk = p.cloneNode(false);
          buffer = word;
          chunk.textContent = buffer;
          this.currentPage.appendChild(chunk);
        } else {
          buffer = '';
        }
      }
    }

    appendBlock(el) {
      this.constrainImages(el);
      this.currentPage.appendChild(el);
      if (this.fits()) return;
      this.currentPage.removeChild(el);

      if (!this.isPageEmpty()) {
        this.startNewPage(true);
        this.currentPage.appendChild(el);
      } else {
        this.currentPage.appendChild(el);
      }
    }

    constrainImages(root) {
      const maxImgHeight = Math.max(120, this.maxContentHeight - 24);
      const imgs = root.tagName === 'IMG' ? [root] : Array.from(root.querySelectorAll('img'));
      imgs.forEach(img => {
        img.style.maxHeight = `${maxImgHeight}px`;
        img.style.width = 'auto';
        img.style.height = 'auto';
      });
    }

    finalizePages() {
      if (this.pages.length > 1 && this.isPageEmpty(this.pages[this.pages.length - 1])) {
        const emptyLast = this.pages.pop();
        if (emptyLast.parentNode) emptyLast.parentNode.removeChild(emptyLast);
      }
      return this.pages;
    }
  }

  /**
   * Collect bounding rectangles (in A4 mm relative to page content origin)
   * for all clickable links on each paginated page.
   */
  function collectPageLinks(pages, pageWidthPx) {
    const mmPerPx = A4_INNER_WIDTH_MM / pageWidthPx;

    return pages.map(page => {
      const pageRect = page.getBoundingClientRect();
      const links = [];

      page.querySelectorAll('a[href]').forEach(anchor => {
        const href = (anchor.getAttribute('href') || '').trim();
        if (!href || href.startsWith('#')) return;
        const fullUrl = anchor.href;
        if (!fullUrl) return;

        const rects = anchor.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i];
          if (r.width <= 0 || r.height <= 0) continue;
          links.push({
            url: fullUrl,
            leftMm: (r.left - pageRect.left) * mmPerPx,
            topMm: (r.top - pageRect.top) * mmPerPx,
            widthMm: r.width * mmPerPx,
            heightMm: r.height * mmPerPx
          });
        }
      });

      return links;
    });
  }

  /**
   * Apply collected hyperlink annotations to the generated jsPDF document.
   */
  function applyLinksToPdf(pdf, pageLinks, pageStartMap) {
    const totalPdfPages = pdf.internal.getNumberOfPages();

    pageLinks.forEach((links, pageIdx) => {
      const startPdfPage = pageStartMap[pageIdx];
      if (!startPdfPage || !links.length) return;

      links.forEach(link => {
        const subPageOffset = Math.max(0, Math.floor(link.topMm / A4_INNER_HEIGHT_MM));
        const targetPage = startPdfPage + subPageOffset;
        if (targetPage < 1 || targetPage > totalPdfPages) return;

        const x = A4_MARGIN_MM + link.leftMm;
        const y = A4_MARGIN_MM + (link.topMm % A4_INNER_HEIGHT_MM);

        try {
          pdf.setPage(targetPage);
          pdf.link(x, y, link.widthMm, link.heightMm, { url: link.url });
        } catch (err) {
          // Ignore invalid annotation bounds without failing export
        }
      });
    });

    pdf.setPage(totalPdfPages);
  }

  class PdfExporter {
    /**
     * @param {HTMLElement} previewElement - Container with rendered HTML
     * @param {Function} getFileName - Returns current document title string
     * @param {Function} onStatus - Status notification callback: (msg, type) => void
     */
    constructor(previewElement, getFileName, onStatus) {
      this.previewElement = previewElement;
      this.getFileName = getFileName;
      this.onStatus = onStatus;
      this.isExporting = false;
    }

    /**
     * Get clean PDF base filename
     */
    getPdfFileName() {
      const name = this.getFileName ? this.getFileName() : 'document';
      const baseName = name.replace(/\.(md|markdown|pmd|txt)$/i, '');
      return `${baseName || 'document'}.pdf`;
    }

    /**
     * Method 1: Direct PDF generation via per-page DOM pagination + html2pdf.js
     */
    async exportDirectPdf() {
      if (this.isExporting) return;
      if (!window.html2pdf) {
        if (this.onStatus) this.onStatus('PDF engine not loaded. Try Native Print instead.', 'error');
        return;
      }

      this.isExporting = true;
      if (this.onStatus) this.onStatus('Generating PDF, please wait...', 'info');

      const pdfFileName = this.getPdfFileName();
      let unmountStyles = null;
      let stage = null;

      try {
        unmountStyles = mountPdfStyles(document);
        const workRoot = await prepareExportSource(this.previewElement);

        stage = document.createElement('div');
        stage.style.cssText = [
          'position: fixed',
          'left: -10000px',
          'top: 0',
          `width: ${A4_INNER_WIDTH_MM}mm`,
          'visibility: hidden',
          'pointer-events: none',
          'z-index: -1',
          'background: #ffffff'
        ].join('; ');
        document.body.appendChild(stage);

        const paginator = new PdfPaginator(stage);
        paginator.paginateNodes(workRoot.childNodes);
        const pages = paginator.finalizePages();
        const pageLinks = collectPageLinks(pages, paginator.pageWidthPx);

        // Give html2canvas a bottom padding cushion so last-line descenders are never clipped
        pages.forEach(page => {
          page.style.setProperty('padding-bottom', `${CANVAS_BOTTOM_CUSHION_PX}px`, 'important');
        });

        const pageOpt = {
          margin: [A4_MARGIN_MM, A4_MARGIN_MM, A4_MARGIN_MM, A4_MARGIN_MM],
          filename: pdfFileName,
          enableLinks: false,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            logging: false,
            scrollX: 0,
            scrollY: 0,
            backgroundColor: '#ffffff',
            onclone: (clonedDoc) => {
              mountPdfStyles(clonedDoc);
            }
          },
          jsPDF: {
            unit: 'mm',
            format: 'a4',
            orientation: 'portrait'
          },
          pagebreak: {
            mode: [],
            before: [],
            after: [],
            avoid: []
          }
        };

        const pageStartMap = [];
        pageStartMap[0] = 1;

        const firstWorker = window.html2pdf().set(pageOpt).from(pages[0]);
        const pdf = await firstWorker.toPdf().get('pdf');

        for (let i = 1; i < pages.length; i++) {
          pageStartMap[i] = pdf.internal.getNumberOfPages() + 1;
          const canvas = await window.html2pdf().set(pageOpt).from(pages[i]).toCanvas().get('canvas');
          addCanvasToPdf(pdf, canvas, true);
        }

        applyLinksToPdf(pdf, pageLinks, pageStartMap);
        pdf.save(pdfFileName);

        if (this.onStatus) {
          this.onStatus(`PDF exported: "${pdfFileName}"`, 'success');
        }
      } catch (err) {
        console.error('PDF generation error:', err);
        if (this.onStatus) {
          this.onStatus('Failed to generate PDF. Falling back to browser print.', 'error');
        }
        this.exportNativePrint();
      } finally {
        if (stage && stage.parentNode) stage.parentNode.removeChild(stage);
        if (unmountStyles) unmountStyles();
        this.isExporting = false;
      }
    }

    /**
     * Method 2: Browser Print Dialog (@media print)
     */
    exportNativePrint() {
      if (this.onStatus) this.onStatus('Opening print dialog...', 'info');

      const originalTitle = document.title;
      const pdfFileName = this.getPdfFileName().replace(/\.pdf$/, '');
      document.title = pdfFileName;

      // Small delay to ensure title is applied for default save dialog name
      setTimeout(() => {
        window.print();
        setTimeout(() => {
          document.title = originalTitle;
        }, 1000);
      }, 100);
    }
  }

  window.PdfExporter = PdfExporter;
})();

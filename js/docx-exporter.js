/**
 * Native Office Open XML (.docx) Exporter Module
 * Builds a complete, standards-compliant .docx ZIP archive offline in pure JS
 * using browser-native CompressionStream('deflate-raw') with STORE fallback.
 */

(function() {
  'use strict';

  // A4 geometry in twips (1440 twips = 1 inch, 15mm ≈ 850 twips)
  const PAGE_W_TWIPS = 11906;
  const PAGE_H_TWIPS = 16838;
  const MARGIN_TWIPS = 850;
  const CONTENT_W_TWIPS = PAGE_W_TWIPS - 2 * MARGIN_TWIPS; // 10206 twips
  const EMU_PER_PX = 9525;
  const MAX_IMG_W_EMU = 6481010; // ~180mm
  const MAX_IMG_H_EMU = 8500000; // ~236mm

  const HLJS_COLORS = {
    'hljs-doctag': 'D73A49',
    'hljs-keyword': 'D73A49',
    'hljs-template-tag': 'D73A49',
    'hljs-template-variable': 'D73A49',
    'hljs-type': 'D73A49',
    'hljs-variable': '005CC5',
    'hljs-title': '6F42C1',
    'hljs-function_': '6F42C1',
    'hljs-class_': '6F42C1',
    'hljs-attr': '005CC5',
    'hljs-attribute': '005CC5',
    'hljs-literal': '005CC5',
    'hljs-meta': '005CC5',
    'hljs-number': '005CC5',
    'hljs-operator': '005CC5',
    'hljs-selector-attr': '005CC5',
    'hljs-selector-class': '005CC5',
    'hljs-selector-id': '005CC5',
    'hljs-string': '032F62',
    'hljs-regexp': '032F62',
    'hljs-built_in': 'E36209',
    'hljs-symbol': 'E36209',
    'hljs-code': '6A737D',
    'hljs-comment': '6A737D',
    'hljs-formula': '6A737D',
    'hljs-name': '22863A',
    'hljs-quote': '22863A',
    'hljs-selector-pseudo': '22863A',
    'hljs-selector-tag': '22863A',
    'hljs-subst': '24292E',
    'hljs-section': '005CC5',
    'hljs-bullet': '735C0F',
    'hljs-emphasis': '24292E',
    'hljs-strong': '24292E',
    'hljs-addition': '22863A',
    'hljs-deletion': 'B31D28'
  };

  const ALERT_THEMES = {
    note: { border: '0969DA', fill: 'F0F7FF', color: '0969DA', icon: '\u2139', title: 'NOTE' },
    tip: { border: '1A7F37', fill: 'F0FFF4', color: '1A7F37', icon: '\u2713', title: 'TIP' },
    important: { border: '8250DF', fill: 'FAF5FF', color: '8250DF', icon: '\u25C6', title: 'IMPORTANT' },
    warning: { border: '9A6700', fill: 'FFFBEB', color: '9A6700', icon: '\u25B2', title: 'WARNING' },
    caution: { border: 'CF222E', fill: 'FEF2F2', color: 'CF222E', icon: '\u2716', title: 'CAUTION' }
  };

  const HEADING_CONFIG = {
    H1: { style: 'Heading1', size: 40, borderBottom: true },
    H2: { style: 'Heading2', size: 31, borderBottom: true },
    H3: { style: 'Heading3', size: 26, borderBottom: false },
    H4: { style: 'Heading4', size: 23, borderBottom: false },
    H5: { style: 'Heading5', size: 21, borderBottom: false },
    H6: { style: 'Heading6', size: 20, borderBottom: false }
  };

  const textEncoder = new TextEncoder();

  // Standard 256-entry IEEE 802.3 CRC-32 lookup table
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function getDosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear());
    const dosTime =
      ((date.getHours() & 0x1F) << 11) |
      ((date.getMinutes() & 0x3F) << 5) |
      ((date.getSeconds() >> 1) & 0x1F);
    const dosDate =
      (((year - 1980) & 0x7F) << 9) |
      (((date.getMonth() + 1) & 0x0F) << 5) |
      (date.getDate() & 0x1F);
    return { dosTime, dosDate };
  }

  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    } catch (err) {
      return null;
    }
  }

  /**
   * Minimal, standards-compliant ZIP builder supporting deflate-raw and STORE.
   */
  class ZipBuilder {
    constructor() {
      this.entries = [];
      const now = getDosDateTime();
      this.dosTime = now.dosTime;
      this.dosDate = now.dosDate;
    }

    async addFile(path, content) {
      const raw = typeof content === 'string' ? textEncoder.encode(content) : content;
      const nameBytes = textEncoder.encode(path);
      const crc = crc32(raw);

      let method = 0; // STORE
      let payload = raw;
      if (raw.length > 64) {
        const compressed = await deflateRaw(raw);
        if (compressed && compressed.length < raw.length) {
          method = 8; // DEFLATE
          payload = compressed;
        }
      }

      this.entries.push({
        nameBytes,
        crc,
        method,
        uncompSize: raw.length,
        compSize: payload.length,
        payload,
        offset: 0
      });
    }

    buildBlob() {
      let totalSize = 22; // End of Central Directory
      for (const e of this.entries) {
        totalSize += 30 + e.nameBytes.length + e.compSize; // Local file header + data
        totalSize += 46 + e.nameBytes.length;              // Central directory header
      }

      const out = new Uint8Array(totalSize);
      const view = new DataView(out.buffer);
      let pos = 0;

      // 1. Local File Headers + File Payloads
      for (const e of this.entries) {
        e.offset = pos;
        view.setUint32(pos, 0x04034B50, true);      // Signature
        view.setUint16(pos + 4, 20, true);          // Version needed (2.0)
        view.setUint16(pos + 6, 0x0800, true);      // Flags: UTF-8 filename
        view.setUint16(pos + 8, e.method, true);    // Compression method
        view.setUint16(pos + 10, this.dosTime, true);
        view.setUint16(pos + 12, this.dosDate, true);
        view.setUint32(pos + 14, e.crc, true);
        view.setUint32(pos + 18, e.compSize, true);
        view.setUint32(pos + 22, e.uncompSize, true);
        view.setUint16(pos + 26, e.nameBytes.length, true);
        view.setUint16(pos + 28, 0, true);          // Extra length
        pos += 30;
        out.set(e.nameBytes, pos);
        pos += e.nameBytes.length;
        out.set(e.payload, pos);
        pos += e.compSize;
      }

      const cdOffset = pos;

      // 2. Central Directory Headers
      for (const e of this.entries) {
        view.setUint32(pos, 0x02014B50, true);      // Signature
        view.setUint16(pos + 4, 20, true);          // Version made by
        view.setUint16(pos + 6, 20, true);          // Version needed
        view.setUint16(pos + 8, 0x0800, true);      // Flags: UTF-8 filename
        view.setUint16(pos + 10, e.method, true);
        view.setUint16(pos + 12, this.dosTime, true);
        view.setUint16(pos + 14, this.dosDate, true);
        view.setUint32(pos + 16, e.crc, true);
        view.setUint32(pos + 20, e.compSize, true);
        view.setUint32(pos + 24, e.uncompSize, true);
        view.setUint16(pos + 28, e.nameBytes.length, true);
        view.setUint16(pos + 30, 0, true);          // Extra length
        view.setUint16(pos + 32, 0, true);          // Comment length
        view.setUint16(pos + 34, 0, true);          // Disk number start
        view.setUint16(pos + 36, 0, true);          // Internal file attrs
        view.setUint32(pos + 38, 0, true);          // External file attrs
        view.setUint32(pos + 42, e.offset, true);   // Relative offset of local header
        pos += 46;
        out.set(e.nameBytes, pos);
        pos += e.nameBytes.length;
      }

      const cdSize = pos - cdOffset;

      // 3. End of Central Directory Record
      view.setUint32(pos, 0x06054B50, true);        // Signature
      view.setUint16(pos + 4, 0, true);             // Disk number
      view.setUint16(pos + 6, 0, true);             // Start disk
      view.setUint16(pos + 8, this.entries.length, true);
      view.setUint16(pos + 10, this.entries.length, true);
      view.setUint32(pos + 12, cdSize, true);
      view.setUint32(pos + 16, cdOffset, true);
      view.setUint16(pos + 20, 0, true);            // Comment length

      return new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
    }
  }

  function escapeXml(str) {
    return String(str)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function sanitizeHref(rawHref) {
    if (!rawHref) return '';
    const trimmed = String(rawHref).trim();
    if (!trimmed || trimmed.startsWith('#')) return '';
    const normalized = trimmed.replace(/[\x00-\x1f\x7f-\x9f\s]/g, '').toLowerCase();
    if (
      normalized.startsWith('javascript:') ||
      normalized.startsWith('vbscript:') ||
      normalized.startsWith('data:')
    ) {
      return '';
    }
    return trimmed;
  }

  function isWhitespaceText(node) {
    return node.nodeType === Node.TEXT_NODE && !node.nodeValue.trim();
  }

  /**
   * Strip leading and trailing whitespace-only text nodes while preserving
   * intentional whitespace between sibling inline elements.
   */
  function trimInlineNodeList(nodes) {
    const arr = Array.from(nodes);
    while (arr.length > 0 && isWhitespaceText(arr[0])) {
      arr.shift();
    }
    while (arr.length > 0 && isWhitespaceText(arr[arr.length - 1])) {
      arr.pop();
    }
    return arr;
  }

  function isManualPageBreak(el) {
    return (
      el &&
      el.nodeType === Node.ELEMENT_NODE &&
      (el.classList.contains('page-break') || el.classList.contains('html2pdf__page-break'))
    );
  }

  function decodeBase64ToUint8Array(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function extractHljsStyle(el, style) {
    if (!el || !el.classList) return style;
    const next = { ...style };
    for (const cls of el.classList) {
      if (HLJS_COLORS[cls]) {
        next.color = HLJS_COLORS[cls];
      }
      if (cls === 'hljs-strong' || cls === 'hljs-section') {
        next.bold = true;
      }
      if (cls === 'hljs-emphasis') {
        next.italic = true;
      }
      if (cls === 'hljs-addition') {
        next.shadingFill = 'F0FFF4';
      } else if (cls === 'hljs-deletion') {
        next.shadingFill = 'FFEEF0';
      }
    }
    return next;
  }

  /**
   * Wait briefly for any pending <img> elements in the preview before reading dimensions/pixels.
   */
  function waitForImages(root, timeoutMs = 2500) {
    const pending = Array.from(root.querySelectorAll('img')).filter(img => !img.complete);
    if (pending.length === 0) return Promise.resolve();

    return new Promise((resolve) => {
      let remaining = pending.length;
      const timer = setTimeout(resolve, timeoutMs);
      pending.forEach(img => {
        const done = () => {
          img.removeEventListener('load', done);
          img.removeEventListener('error', done);
          remaining -= 1;
          if (remaining <= 0) {
            clearTimeout(timer);
            resolve();
          }
        };
        img.addEventListener('load', done);
        img.addEventListener('error', done);
      });
    });
  }

  /**
   * Extract PNG/JPEG binary data and natural pixel dimensions from an <img> element.
   */
  function extractImageData(imgEl) {
    const src = (imgEl.getAttribute('src') || '').trim();
    const natW =
      parseInt(imgEl.getAttribute('data-natural-width'), 10) ||
      imgEl.naturalWidth ||
      parseInt(imgEl.getAttribute('width'), 10) ||
      imgEl.width ||
      400;
    const natH =
      parseInt(imgEl.getAttribute('data-natural-height'), 10) ||
      imgEl.naturalHeight ||
      parseInt(imgEl.getAttribute('height'), 10) ||
      imgEl.height ||
      300;

    // 1. Direct base64 PNG/JPEG data URI
    const dataMatch = src.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/i);
    if (dataMatch) {
      const subtype = dataMatch[1].toLowerCase() === 'jpg' ? 'jpeg' : dataMatch[1].toLowerCase();
      return {
        bytes: decodeBase64ToUint8Array(dataMatch[2]),
        ext: subtype === 'jpeg' ? 'jpg' : 'png',
        contentType: subtype === 'jpeg' ? 'image/jpeg' : 'image/png',
        widthPx: natW,
        heightPx: natH
      };
    }

    // 2. Loaded HTMLImageElement -> draw onto canvas to convert/extract PNG bytes
    if (imgEl.complete && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(imgEl, 0, 0);
        const pngDataUrl = canvas.toDataURL('image/png');
        const base64 = pngDataUrl.split(',')[1];
        if (base64) {
          return {
            bytes: decodeBase64ToUint8Array(base64),
            ext: 'png',
            contentType: 'image/png',
            widthPx: imgEl.naturalWidth,
            heightPx: imgEl.naturalHeight
          };
        }
      } catch (err) {
        // Cross-origin tainted canvas: fall back cleanly to alt text placeholder
        return null;
      }
    }

    return null;
  }

  /**
   * Draw a high-DPI 48x48 rounded checkbox PNG so checked and unchecked task
   * items share identical size, corner radius, and alignment across Word suites.
   */
  function createCheckboxPngBytes(checked) {
    try {
      const size = 48;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      const x = 4;
      const y = 4;
      const w = 40;
      const h = 40;
      const r = 8;

      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();

      if (checked) {
        ctx.fillStyle = '#2563EB';
        ctx.fill();
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(14, 24);
        ctx.lineTo(21, 31);
        ctx.lineTo(34, 17);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }

      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1];
      return base64 ? decodeBase64ToUint8Array(base64) : null;
    } catch (err) {
      return null;
    }
  }

  function buildParagraphXml(runsXml, options = {}) {
    const {
      pStyle = null,
      keepNext = false,
      keepLines = false,
      pageBreakBefore = false,
      borderBottom = null,
      shadingFill = null,
      tabStopLeft = null,
      numId = null,
      ilvl = 0,
      spacingBefore = null,
      spacingAfter = null,
      lineSpacing = null,
      indentLeft = null,
      indentHanging = null,
      jc = null,
      outlineLvl = null
    } = options;

    const pPrParts = [];
    if (pStyle) pPrParts.push(`<w:pStyle w:val="${escapeXml(pStyle)}"/>`);
    if (keepNext) pPrParts.push('<w:keepNext/>');
    if (keepLines) pPrParts.push('<w:keepLines/>');
    if (pageBreakBefore) pPrParts.push('<w:pageBreakBefore/>');

    if (numId !== null && numId !== undefined) {
      pPrParts.push(
        `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`
      );
    }

    if (borderBottom) {
      const { val = 'single', sz = 6, space = 4, color = 'E2E8F0' } = borderBottom;
      pPrParts.push(
        `<w:pBdr><w:bottom w:val="${val}" w:sz="${sz}" w:space="${space}" w:color="${color}"/></w:pBdr>`
      );
    }

    if (shadingFill) {
      pPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${shadingFill}"/>`);
    }

    if (tabStopLeft !== null && tabStopLeft !== undefined) {
      pPrParts.push(`<w:tabs><w:tab w:val="left" w:pos="${tabStopLeft}"/></w:tabs>`);
    }

    if (spacingBefore !== null || spacingAfter !== null || lineSpacing !== null) {
      const attrs = [];
      if (spacingBefore !== null) attrs.push(`w:before="${spacingBefore}"`);
      if (spacingAfter !== null) attrs.push(`w:after="${spacingAfter}"`);
      if (lineSpacing !== null) attrs.push(`w:line="${lineSpacing}" w:lineRule="auto"`);
      pPrParts.push(`<w:spacing ${attrs.join(' ')}/>`);
    }

    if (indentLeft !== null || indentHanging !== null) {
      const attrs = [];
      if (indentLeft !== null) attrs.push(`w:left="${indentLeft}"`);
      if (indentHanging !== null) attrs.push(`w:hanging="${indentHanging}"`);
      pPrParts.push(`<w:ind ${attrs.join(' ')}/>`);
    }

    if (jc) {
      pPrParts.push(`<w:jc w:val="${escapeXml(jc)}"/>`);
    }

    if (outlineLvl !== null && outlineLvl !== undefined) {
      pPrParts.push(`<w:outlineLvl w:val="${outlineLvl}"/>`);
    }

    const pPr = pPrParts.length > 0 ? `<w:pPr>${pPrParts.join('')}</w:pPr>` : '';
    return `<w:p>${pPr}${runsXml}</w:p>`;
  }

  function buildRunXml(text, style = {}) {
    const rPrParts = [];
    if (style.rStyle) rPrParts.push(`<w:rStyle w:val="${escapeXml(style.rStyle)}"/>`);

    if (style.font) {
      const f = escapeXml(style.font);
      rPrParts.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`);
    }

    if (style.bold) rPrParts.push('<w:b/>');
    if (style.italic) rPrParts.push('<w:i/>');
    if (style.strike) rPrParts.push('<w:strike/>');
    if (style.color) rPrParts.push(`<w:color w:val="${style.color}"/>`);

    if (style.fontSizeHalfPt) {
      rPrParts.push(`<w:sz w:val="${style.fontSizeHalfPt}"/><w:szCs w:val="${style.fontSizeHalfPt}"/>`);
    }

    if (style.highlight) {
      rPrParts.push(`<w:highlight w:val="${escapeXml(style.highlight)}"/>`);
    }
    if (style.underline) {
      rPrParts.push(`<w:u w:val="${escapeXml(style.underline)}"/>`);
    }
    if (style.border) {
      const { sz = 4, space = 1, color = 'E2E8F0' } = style.border;
      rPrParts.push(`<w:bdr w:val="single" w:sz="${sz}" w:space="${space}" w:color="${color}"/>`);
    }
    if (style.shadingFill) {
      rPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${style.shadingFill}"/>`);
    }
    if (style.vertAlign) {
      rPrParts.push(`<w:vertAlign w:val="${escapeXml(style.vertAlign)}"/>`);
    }

    const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
    if (style.breakOnly) {
      return `<w:r>${rPr}<w:br/></w:r>`;
    }
    return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
  }

  /**
   * Stateful OOXML document builder that converts rendered DOM nodes into full
   * WordprocessingML XML plus relationships, numbering instances, and media assets.
   */
  class DocxBuilder {
    constructor(title, version) {
      this.title = title || 'Document';
      this.version = version || '0.41';
      this.relIdCounter = 4; // 1=styles, 2=numbering, 3=settings
      this.rels = [];
      this.mediaFiles = [];
      this.imageExtensions = new Set();
      this.checkboxRelIds = { checked: null, unchecked: null };
      this.docPrCounter = 1;
      this.numIdCounter = 2; // 1=unordered bullet abstractNum 0
      this.orderedLists = [];
      this.bodyParts = [];
      this.lastWasPageBreak = false;
    }

    nextRelId() {
      return `rId${this.relIdCounter++}`;
    }

    addHyperlinkRel(url) {
      const rId = this.nextRelId();
      this.rels.push({
        id: rId,
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
        target: url,
        targetMode: 'External'
      });
      return rId;
    }

    addImageRel(imageInfo) {
      const idx = this.mediaFiles.length + 1;
      const filename = `image${idx}.${imageInfo.ext}`;
      const zipPath = `word/media/${filename}`;
      const rId = this.nextRelId();

      this.mediaFiles.push({ path: zipPath, bytes: imageInfo.bytes });
      this.imageExtensions.add(imageInfo.ext);
      this.rels.push({
        id: rId,
        type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
        target: `media/${filename}`,
        targetMode: null
      });
      return rId;
    }

    allocateOrderedListNumId(startVal = 1, ilvl = 0) {
      const numId = this.numIdCounter++;
      this.orderedLists.push({ numId, start: Math.max(1, startVal), ilvl });
      return numId;
    }

    createInlineState(overrides = {}) {
      return {
        bold: false,
        italic: false,
        strike: false,
        underline: null,
        vertAlign: null,
        color: null,
        font: null,
        fontSizeHalfPt: null,
        shadingFill: null,
        border: null,
        highlight: null,
        rStyle: null,
        ...overrides
      };
    }

    normalizeHtmlText(raw, state) {
      if (!raw) return '';
      if (state.preserveWhitespace) return raw;
      return raw.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
    }

    convertInlineNodes(nodes, inheritedState) {
      const state = inheritedState || this.createInlineState();
      const out = [];

      for (const node of Array.from(nodes)) {
        if (node.nodeType === Node.TEXT_NODE) {
          const txt = this.normalizeHtmlText(node.nodeValue, state);
          if (txt) {
            out.push(buildRunXml(txt, state));
          }
          continue;
        }

        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = node.tagName;

        if (tag === 'BR') {
          out.push(buildRunXml('', { ...state, breakOnly: true }));
          continue;
        }

        if (tag === 'IMG') {
          out.push(this.buildImageRunXml(node, state.maxWidthTwips || CONTENT_W_TWIPS));
          continue;
        }

        if (tag === 'A') {
          const href = sanitizeHref(node.getAttribute('href'));
          const linkState = {
            ...state,
            color: '2563EB',
            underline: 'single',
            rStyle: state.font ? null : 'Hyperlink'
          };
          const innerRuns = this.convertInlineNodes(node.childNodes, linkState);
          if (!innerRuns) continue;

          if (href) {
            const rId = this.addHyperlinkRel(href);
            out.push(`<w:hyperlink r:id="${rId}" w:history="1">${innerRuns}</w:hyperlink>`);
          } else {
            out.push(innerRuns);
          }
          continue;
        }

        if (tag === 'CODE') {
          const baseSize = state.fontSizeHalfPt || 21;
          const codeSize = baseSize >= 24 ? Math.max(18, baseSize - 4) : 19;
          const codeState = {
            ...state,
            rStyle: state.fontSizeHalfPt ? null : 'CodeChar',
            font: 'Consolas',
            fontSizeHalfPt: codeSize,
            color: state.color && state.color !== '111111' ? state.color : '0F172A',
            shadingFill: 'F1F5F9',
            border: { sz: 4, space: 1, color: 'E2E8F0' },
            preserveWhitespace: true
          };
          out.push(this.convertInlineNodes(node.childNodes, codeState));
          continue;
        }

        if (tag === 'KBD') {
          const kbdState = {
            ...state,
            font: 'Consolas',
            fontSizeHalfPt: 18,
            color: '0F172A',
            shadingFill: 'F1F5F9',
            border: { sz: 6, space: 1, color: 'CBD5E1' },
            preserveWhitespace: true
          };
          out.push(this.convertInlineNodes(node.childNodes, kbdState));
          continue;
        }

        if (tag === 'INPUT') {
          const type = (node.getAttribute('type') || '').toLowerCase();
          if (node.classList.contains('pmd-field') || type === 'text') {
            const val = (node.value || node.getAttribute('value') || '').trim();
            out.push(buildRunXml(val || '____________', {
              ...state,
              color: val ? '1A4F8B' : '64748B',
              underline: 'single'
            }));
            continue;
          }
          if (node.classList.contains('pmd-check') || type === 'checkbox') {
            const isChecked = Boolean(node.checked || node.hasAttribute('checked'));
            const rId = this.getCheckboxRelId(isChecked);
            if (rId) {
              out.push(this.createInlineDrawingRunXml(rId, 118000, 118000, isChecked ? 'Checked' : 'Unchecked', '<w:rPr><w:position w:val="-2"/></w:rPr>') + buildRunXml(' ', state));
            } else {
              out.push(buildRunXml(isChecked ? '\u2611 ' : '\u2610 ', { ...state, color: isChecked ? '2563EB' : '64748B' }));
            }
            continue;
          }
          if (node.classList.contains('pmd-choice') || type === 'radio') {
            const isChecked = Boolean(node.checked || node.hasAttribute('checked'));
            out.push(buildRunXml(isChecked ? '\u25C9 ' : '\u25CB ', {
              ...state,
              color: isChecked ? '2563EB' : '64748B'
            }));
            continue;
          }
        }

        if (tag === 'MARK') {
          out.push(this.convertInlineNodes(node.childNodes, { ...state, highlight: 'yellow' }));
          continue;
        }

        let nextState = state;
        if (tag === 'STRONG' || tag === 'B') {
          nextState = { ...state, bold: true };
        } else if (tag === 'EM' || tag === 'I') {
          nextState = { ...state, italic: true };
        } else if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') {
          nextState = { ...state, strike: true, color: state.color || '64748B' };
        } else if (tag === 'U' || tag === 'INS') {
          nextState = { ...state, underline: 'single' };
        } else if (tag === 'SUP') {
          nextState = { ...state, vertAlign: 'superscript' };
        } else if (tag === 'SUB') {
          nextState = { ...state, vertAlign: 'subscript' };
        } else if (tag === 'SPAN') {
          nextState = extractHljsStyle(node, state);
        }

        out.push(this.convertInlineNodes(node.childNodes, nextState));
      }

      return out.join('');
    }

    createInlineDrawingRunXml(rId, cx, cy, name, rPrXml = '') {
      const docPrId = this.docPrCounter++;
      const picName = escapeXml(name || `Image ${docPrId}`);

      return `<w:r>${rPrXml}<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
        `<wp:extent cx="${cx}" cy="${cy}"/>` +
        `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
        `<wp:docPr id="${docPrId}" name="${picName}"/>` +
        `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
        `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
        `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${picName}"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
        `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
        `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }

    getCheckboxRelId(checked) {
      const key = checked ? 'checked' : 'unchecked';
      if (this.checkboxRelIds[key]) return this.checkboxRelIds[key];

      const bytes = createCheckboxPngBytes(checked);
      if (!bytes) return null;

      const rId = this.addImageRel({
        bytes,
        ext: 'png',
        contentType: 'image/png'
      });
      this.checkboxRelIds[key] = rId;
      return rId;
    }

    buildCheckboxRunXml(checked) {
      const rId = this.getCheckboxRelId(checked);
      const tabRun = '<w:r><w:tab/></w:r>';
      if (!rId) {
        const fallback = buildRunXml(checked ? '\u2611' : '\u2610', {
          color: checked ? '2563EB' : '64748B',
          fontSizeHalfPt: 22
        });
        return fallback + tabRun;
      }

      const sizeEmu = 127000; // 10pt square icon matching 10.5pt body text
      const label = checked ? 'Checked checkbox' : 'Unchecked checkbox';
      return this.createInlineDrawingRunXml(rId, sizeEmu, sizeEmu, label, '<w:rPr><w:position w:val="-3"/></w:rPr>') + tabRun;
    }

    buildImageRunXml(imgEl, maxWidthTwips = CONTENT_W_TWIPS) {
      const imgData = extractImageData(imgEl);
      const alt = (imgEl.getAttribute('alt') || 'Image').trim();

      if (!imgData) {
        return buildRunXml(`[Image: ${alt}]`, { italic: true, color: '64748B' });
      }

      const rId = this.addImageRel(imgData);
      const maxWidthEmu = Math.min(MAX_IMG_W_EMU, Math.floor(maxWidthTwips * 635));
      let cx = Math.round(imgData.widthPx * EMU_PER_PX);
      let cy = Math.round(imgData.heightPx * EMU_PER_PX);

      if (cx > maxWidthEmu) {
        const scale = maxWidthEmu / cx;
        cx = maxWidthEmu;
        cy = Math.round(cy * scale);
      }
      if (cy > MAX_IMG_H_EMU) {
        const scale = MAX_IMG_H_EMU / cy;
        cy = MAX_IMG_H_EMU;
        cx = Math.round(cx * scale);
      }

      cx = Math.max(cx, EMU_PER_PX);
      cy = Math.max(cy, EMU_PER_PX);

      return this.createInlineDrawingRunXml(rId, cx, cy, alt || 'Image');
    }

    convertNodes(nodes, context) {
      const blocks = [];
      for (const node of Array.from(nodes)) {
        if (isWhitespaceText(node)) continue;

        if (node.nodeType === Node.TEXT_NODE) {
          const text = this.normalizeHtmlText(node.nodeValue, {});
          if (text.trim()) {
            blocks.push(
              buildParagraphXml(
                buildRunXml(text.trim(), context.inlineStyle || {}),
                {
                  indentLeft: context.indentLeft || null,
                  spacingAfter: context.inTableCell ? 80 : 140,
                  lineSpacing: 276
                }
              )
            );
            this.lastWasPageBreak = false;
          }
          continue;
        }

        if (node.nodeType !== Node.ELEMENT_NODE) continue;

        if (isManualPageBreak(node)) {
          if (!context.inTableCell && this.bodyParts.length + blocks.length > 0 && !this.lastWasPageBreak) {
            blocks.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
            this.lastWasPageBreak = true;
          }
          continue;
        }

        const tag = node.tagName;

        if (HEADING_CONFIG[tag]) {
          blocks.push(this.convertHeading(node, context));
          this.lastWasPageBreak = false;
        } else if (tag === 'P') {
          const pXml = this.convertParagraph(node, context);
          if (pXml) {
            blocks.push(pXml);
            this.lastWasPageBreak = false;
          }
        } else if (tag === 'HR') {
          blocks.push(
            buildParagraphXml('', {
              borderBottom: { val: 'single', sz: 12, space: 4, color: 'E2E8F0' },
              spacingBefore: 120,
              spacingAfter: 180
            })
          );
          this.lastWasPageBreak = false;
        } else if (tag === 'UL' || tag === 'OL') {
          blocks.push(...this.convertList(node, context));
          this.lastWasPageBreak = false;
        } else if (tag === 'TABLE') {
          blocks.push(this.convertTable(node, context));
          this.lastWasPageBreak = false;
        } else if (node.classList.contains('markdown-alert') || node.classList.contains('pmd-dir-note') || node.classList.contains('pmd-dir-tip') || node.classList.contains('pmd-dir-important') || node.classList.contains('pmd-dir-warning') || node.classList.contains('pmd-dir-caution')) {
          blocks.push(this.convertAlert(node, context));
          this.lastWasPageBreak = false;
        } else if (node.classList.contains('pmd-comments-section')) {
          blocks.push(...this.convertNodes(node.childNodes, {
            ...context,
            inlineStyle: { ...(context.inlineStyle || {}), fontSizeHalfPt: 19, color: '334155' }
          }));
          this.lastWasPageBreak = false;
        } else if (tag === 'BLOCKQUOTE') {
          blocks.push(this.convertBlockquote(node, context));
          this.lastWasPageBreak = false;
        } else if (node.classList.contains('code-block-wrapper') || tag === 'PRE') {
          blocks.push(this.convertCodeBlock(node, context));
          this.lastWasPageBreak = false;
        } else if (tag === 'FIGURE') {
          blocks.push(...this.convertFigure(node, context));
          this.lastWasPageBreak = false;
        } else if (tag === 'IMG') {
          const imgRun = this.buildImageRunXml(node, context.availableWidthTwips);
          blocks.push(buildParagraphXml(imgRun, { spacingAfter: 140 }));
          this.lastWasPageBreak = false;
        } else {
          // Generic wrapper (<div>, <section>, <article>, etc.)
          blocks.push(...this.convertNodes(node.childNodes, context));
        }
      }
      return blocks;
    }

    convertHeading(el, context) {
      const cfg = HEADING_CONFIG[el.tagName];
      const inlineState = this.createInlineState({
        ...(context.inlineStyle || {}),
        fontSizeHalfPt: cfg.size,
        maxWidthTwips: context.availableWidthTwips
      });
      const runs = this.convertInlineNodes(el.childNodes, inlineState);
      return buildParagraphXml(runs, {
        pStyle: cfg.style,
        indentLeft: context.indentLeft || null
      });
    }

    convertParagraph(el, context) {
      const trimmedNodes = trimInlineNodeList(el.childNodes);
      if (trimmedNodes.length === 0) return '';
      const inlineState = this.createInlineState({
        ...(context.inlineStyle || {}),
        maxWidthTwips: context.availableWidthTwips
      });
      const runs = this.convertInlineNodes(trimmedNodes, inlineState);
      if (!runs) return '';
      return buildParagraphXml(runs, {
        indentLeft: context.indentLeft || null,
        spacingBefore: context.spacingBefore || 0,
        spacingAfter: context.inTableCell ? 80 : 140,
        lineSpacing: 276
      });
    }

    convertList(listEl, context) {
      const level = Math.min(8, context.listLevel !== undefined ? context.listLevel : 0);
      const isOrdered = listEl.tagName === 'OL';
      const isTaskList = listEl.classList.contains('contains-task-list');
      const startVal = isOrdered ? parseInt(listEl.getAttribute('start') || '1', 10) : 1;
      const numId = isOrdered ? this.allocateOrderedListNumId(startVal, level) : 1;
      const items = Array.from(listEl.children).filter(c => c.tagName === 'LI');
      const blocks = [];

      items.forEach((li, idx) => {
        const isLast = idx === items.length - 1;
        const isTaskItem = isTaskList || li.classList.contains('task-list-item');
        const liLeftTwips = 420 + level * 360;

        if (isTaskItem) {
          const chk = li.querySelector('.task-list-item-checkbox, input[type="checkbox"]');
          const checked = Boolean(chk && (chk.checked || chk.hasAttribute('checked')));
          const contentContainer = li.querySelector('.task-content') || li;
          const inlineRuns = this.convertTaskInlineContent(contentContainer, context);
          const checkRuns = this.buildCheckboxRunXml(checked);
          const taskIndent = 360 + level * 360;
          blocks.push(
            buildParagraphXml(checkRuns + inlineRuns, {
              indentLeft: taskIndent,
              indentHanging: 280,
              tabStopLeft: taskIndent,
              spacingAfter: isLast && level === 0 ? 140 : 80,
              lineSpacing: 276
            })
          );
          return;
        }

        // Partition child nodes of <li> into inline segments and block elements
        const inlineBuffer = [];
        let emittedFirstPara = false;

        const flushInlineSegment = (trailingBlock) => {
          const trimmed = trimInlineNodeList(inlineBuffer);
          inlineBuffer.length = 0;
          if (trimmed.length === 0) return;

          const inlineState = this.createInlineState({
            ...(context.inlineStyle || {}),
            maxWidthTwips: Math.max(2000, context.availableWidthTwips - liLeftTwips)
          });
          const runs = this.convertInlineNodes(trimmed, inlineState);
          if (!runs) return;

          if (!emittedFirstPara) {
            emittedFirstPara = true;
            blocks.push(
              buildParagraphXml(runs, {
                pStyle: 'ListParagraph',
                numId,
                ilvl: level,
                spacingAfter: isLast && !trailingBlock && level === 0 ? 140 : 70,
                lineSpacing: 276
              })
            );
          } else {
            blocks.push(
              buildParagraphXml(runs, {
                indentLeft: liLeftTwips,
                spacingAfter: isLast && !trailingBlock && level === 0 ? 140 : 70,
                lineSpacing: 276
              })
            );
          }
        };

        for (const child of Array.from(li.childNodes)) {
          if (child.nodeType === Node.ELEMENT_NODE && this.isBlockElement(child)) {
            flushInlineSegment(true);
            if (!emittedFirstPara) {
              // Emit empty numbered/bulleted anchor paragraph if <li> begins directly with a block tag
              if (child.tagName === 'P') {
                emittedFirstPara = true;
                const pRuns = this.convertInlineNodes(
                  trimInlineNodeList(child.childNodes),
                  this.createInlineState({
                    ...(context.inlineStyle || {}),
                    maxWidthTwips: Math.max(2000, context.availableWidthTwips - liLeftTwips)
                  })
                );
                blocks.push(
                  buildParagraphXml(pRuns, {
                    pStyle: 'ListParagraph',
                    numId,
                    ilvl: level,
                    spacingAfter: isLast && level === 0 ? 140 : 70,
                    lineSpacing: 276
                  })
                );
                continue;
              }
              emittedFirstPara = true;
              blocks.push(
                buildParagraphXml('', {
                  pStyle: 'ListParagraph',
                  numId,
                  ilvl: level,
                  spacingAfter: 40
                })
              );
            }

            if (child.tagName === 'UL' || child.tagName === 'OL') {
              blocks.push(
                ...this.convertList(child, {
                  ...context,
                  listLevel: level + 1
                })
              );
            } else if (child.tagName === 'P') {
              const pXml = this.convertParagraph(child, {
                ...context,
                indentLeft: liLeftTwips
              });
              if (pXml) blocks.push(pXml);
            } else {
              blocks.push(
                ...this.convertNodes([child], {
                  ...context,
                  indentLeft: liLeftTwips
                })
              );
            }
          } else {
            inlineBuffer.push(child);
          }
        }

        flushInlineSegment(false);
      });

      return blocks;
    }

    convertTaskInlineContent(container, context) {
      const inlineNodes = [];
      for (const child of Array.from(container.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE && child.classList.contains('task-list-item-checkbox')) {
          continue;
        }
        if (child.nodeType === Node.ELEMENT_NODE && child.tagName === 'P') {
          if (inlineNodes.length > 0) inlineNodes.push(document.createElement('br'));
          inlineNodes.push(...Array.from(child.childNodes));
        } else {
          inlineNodes.push(child);
        }
      }
      return this.convertInlineNodes(
        inlineNodes,
        this.createInlineState({
          ...(context.inlineStyle || {}),
          maxWidthTwips: context.availableWidthTwips
        })
      );
    }

    isBlockElement(el) {
      return (
        HEADING_CONFIG[el.tagName] ||
        el.tagName === 'P' ||
        el.tagName === 'UL' ||
        el.tagName === 'OL' ||
        el.tagName === 'TABLE' ||
        el.tagName === 'BLOCKQUOTE' ||
        el.tagName === 'PRE' ||
        el.tagName === 'HR' ||
        el.tagName === 'FIGURE' ||
        el.classList.contains('code-block-wrapper') ||
        el.classList.contains('markdown-alert') ||
        el.classList.contains('pmd-directive') ||
        el.classList.contains('pmd-comments-section') ||
        isManualPageBreak(el)
      );
    }

    computeTableColumnWidths(tableEl, availableWidthTwips, numCols) {
      if (numCols <= 0) return [availableWidthTwips];

      // Try live DOM bounding widths from rendered table first
      const firstRow =
        tableEl.querySelector('thead tr:first-child') ||
        tableEl.querySelector('tbody tr:first-child') ||
        tableEl.querySelector('tr:first-child');

      if (firstRow) {
        const cells = Array.from(firstRow.children);
        if (cells.length === numCols && cells.every(c => (parseInt(c.getAttribute('colspan') || '1', 10) === 1))) {
          const domWidths = cells.map(c => parseFloat(c.style.width) || c.getBoundingClientRect().width);
          const totalDom = domWidths.reduce((s, w) => s + w, 0);
          if (totalDom > 0 && domWidths.every(w => w > 0)) {
            return this.normalizeWidthsToSum(domWidths, availableWidthTwips);
          }
        }
      }

      // Fallback: estimate relative weight from longest text per column
      const weights = new Array(numCols).fill(8);
      const rows = Array.from(tableEl.querySelectorAll('tr'));
      for (const row of rows) {
        let colIdx = 0;
        for (const cell of Array.from(row.children)) {
          const span = Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10));
          if (span === 1 && colIdx < numCols) {
            const len = Math.min(80, Math.max(6, (cell.textContent || '').trim().length));
            weights[colIdx] = Math.max(weights[colIdx], Math.sqrt(len) * 10);
          }
          colIdx += span;
        }
      }

      return this.normalizeWidthsToSum(weights, availableWidthTwips);
    }

    normalizeWidthsToSum(weights, targetTwips) {
      const n = weights.length;
      const minCol = Math.min(900, Math.floor(targetTwips / n));
      const totalWeight = weights.reduce((s, w) => s + Math.max(1, w), 0);

      const widths = weights.map(w => Math.max(minCol, Math.round((Math.max(1, w) / totalWeight) * targetTwips)));
      const currentSum = widths.reduce((s, w) => s + w, 0);
      const diff = targetTwips - currentSum;

      if (diff !== 0) {
        // Adjust widest column so total matches availableWidthTwips exactly
        let widestIdx = 0;
        for (let i = 1; i < n; i++) {
          if (widths[i] > widths[widestIdx]) widestIdx = i;
        }
        widths[widestIdx] = Math.max(minCol, widths[widestIdx] + diff);
      }
      return widths;
    }

    countTableColumns(rows) {
      let maxCols = 1;
      for (const row of rows) {
        let count = 0;
        for (const cell of Array.from(row.children)) {
          if (cell.tagName !== 'TH' && cell.tagName !== 'TD') continue;
          count += Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10));
        }
        if (count > maxCols) maxCols = count;
      }
      return maxCols;
    }

    convertTable(tableEl, context) {
      const theadRows = [];
      const bodyRows = [];

      const collectRows = (parent, isHeaderSection) => {
        for (const child of Array.from(parent.children)) {
          if (child.tagName === 'TR') {
            if (isHeaderSection) theadRows.push(child);
            else bodyRows.push(child);
          }
        }
      };

      for (const child of Array.from(tableEl.children)) {
        if (child.tagName === 'THEAD') collectRows(child, true);
        else if (child.tagName === 'TBODY' || child.tagName === 'TFOOT') collectRows(child, false);
        else if (child.tagName === 'TR') {
          const hasTh = Array.from(child.children).some(c => c.tagName === 'TH');
          if (hasTh && theadRows.length === 0 && bodyRows.length === 0) theadRows.push(child);
          else bodyRows.push(child);
        }
      }

      const allRows = [...theadRows, ...bodyRows];
      if (allRows.length === 0) return '';

      const numCols = this.countTableColumns(allRows);
      const tblIndent = context.indentLeft || 0;
      const tblWidth = Math.max(2000, context.availableWidthTwips - tblIndent);
      const colWidths = this.computeTableColumnWidths(tableEl, tblWidth, numCols);

      // Track active rowspans per grid column
      const activeRowSpans = new Array(numCols).fill(0);
      const xmlRows = [];
      let bodyRowIdx = 0;

      const emitRow = (trEl, isHeader) => {
        const isStriped = !isHeader && (bodyRowIdx % 2 === 1);
        if (!isHeader) bodyRowIdx += 1;

        const cells = Array.from(trEl.children).filter(c => c.tagName === 'TH' || c.tagName === 'TD');
        let cellPointer = 0;
        let gridCol = 0;
        const xmlCells = [];

        while (gridCol < numCols) {
          if (activeRowSpans[gridCol] > 0) {
            // Vertical merge continuation cell
            activeRowSpans[gridCol] -= 1;
            const w = colWidths[gridCol];
            const shdFill = isHeader ? 'F1F5F9' : (isStriped ? 'F8FAFC' : null);
            xmlCells.push(
              `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:vMerge/>` +
              (shdFill ? `<w:shd w:val="clear" w:color="auto" w:fill="${shdFill}"/>` : '') +
              `</w:tcPr><w:p/></w:tc>`
            );
            gridCol += 1;
            continue;
          }

          if (cellPointer >= cells.length) {
            const w = colWidths[gridCol];
            xmlCells.push(`<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`);
            gridCol += 1;
            continue;
          }

          const cell = cells[cellPointer++];
          const colSpan = Math.min(numCols - gridCol, Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10)));
          const rowSpan = Math.max(1, parseInt(cell.getAttribute('rowspan') || '1', 10));

          let spanWidth = 0;
          for (let k = 0; k < colSpan; k++) {
            spanWidth += colWidths[gridCol + k];
            if (rowSpan > 1) {
              activeRowSpans[gridCol + k] = rowSpan - 1;
            }
          }

          const alignClass = cell.classList.contains('pmd-align-center')
            ? 'center'
            : (cell.classList.contains('pmd-align-right') ? 'right' : '');
          const alignAttr = (alignClass || cell.getAttribute('align') || cell.style.textAlign || '').toLowerCase();
          const jc = alignAttr === 'center' ? 'center' : (alignAttr === 'right' ? 'right' : 'left');
          const shdFill = isHeader ? 'F1F5F9' : (isStriped ? 'F8FAFC' : null);

          const tcPrParts = [`<w:tcW w:w="${spanWidth}" w:type="dxa"/>`];
          if (colSpan > 1) tcPrParts.push(`<w:gridSpan w:val="${colSpan}"/>`);
          if (rowSpan > 1) tcPrParts.push('<w:vMerge w:val="restart"/>');
          if (shdFill) tcPrParts.push(`<w:shd w:val="clear" w:color="auto" w:fill="${shdFill}"/>`);
          tcPrParts.push('<w:vAlign w:val="top"/>');

          const cellInlineBase = {
            ...(context.inlineStyle || {}),
            fontSizeHalfPt: 19, // 9.5pt crisp table font
            bold: isHeader || cell.tagName === 'TH' || Boolean(context.inlineStyle && context.inlineStyle.bold),
            color: isHeader ? '0F172A' : '111111',
            maxWidthTwips: Math.max(600, spanWidth - 260)
          };

          const hasCellBlocks = Array.from(cell.children).some(c => this.isBlockElement(c));
          let cellContentXml = '';

          if (hasCellBlocks) {
            const innerBlocks = this.convertNodes(cell.childNodes, {
              availableWidthTwips: Math.max(600, spanWidth - 260),
              indentLeft: 0,
              inTableCell: true,
              inlineStyle: cellInlineBase
            });
            cellContentXml = innerBlocks.join('');
          } else {
            const runs = this.convertInlineNodes(cell.childNodes, this.createInlineState(cellInlineBase));
            if (runs) {
              cellContentXml = buildParagraphXml(runs, { jc, spacingAfter: 40, lineSpacing: 260 });
            }
          }

          // WordprocessingML requires <w:tc> to contain at least one <w:p> and end with a <w:p>
          if (!cellContentXml || cellContentXml.endsWith('</w:tbl>')) {
            cellContentXml += '<w:p/>';
          }

          xmlCells.push(`<w:tc><w:tcPr>${tcPrParts.join('')}</w:tcPr>${cellContentXml}</w:tc>`);
          gridCol += colSpan;
        }

        const trPrParts = ['<w:cantSplit/>'];
        if (isHeader) trPrParts.push('<w:tblHeader/>');

        xmlRows.push(`<w:tr><w:trPr>${trPrParts.join('')}</w:trPr>${xmlCells.join('')}</w:tr>`);
      };

      theadRows.forEach(tr => emitRow(tr, true));
      bodyRows.forEach(tr => emitRow(tr, false));

      const tblGrid = colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('');
      const tblInd = tblIndent > 0 ? `<w:tblInd w:w="${tblIndent}" w:type="dxa"/>` : '';

      const captionEl = Array.from(tableEl.children).find(c => c.tagName === 'CAPTION');
      let captionPara = '';
      let captionTop = false;
      if (captionEl) {
        captionTop = captionEl.classList.contains('pmd-caption-top');
        const capRuns = this.convertInlineNodes(
          captionEl.childNodes,
          this.createInlineState({ italic: true, color: '475569', fontSizeHalfPt: 18 })
        );
        if (capRuns) {
          captionPara = buildParagraphXml(capRuns, {
            spacingBefore: captionTop ? 80 : 40,
            spacingAfter: captionTop ? 60 : 120
          });
        }
      }

      return (
        (captionTop ? captionPara : '') +
        `<w:tbl>` +
        `<w:tblPr>` +
        `<w:tblW w:w="${tblWidth}" w:type="dxa"/>` +
        tblInd +
        `<w:tblBorders>` +
        `<w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>` +
        `<w:left w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>` +
        `<w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>` +
        `<w:right w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>` +
        `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `</w:tblBorders>` +
        `<w:tblLayout w:type="fixed"/>` +
        `<w:tblCellMar>` +
        `<w:top w:w="90" w:type="dxa"/><w:left w:w="130" w:type="dxa"/>` +
        `<w:bottom w:w="90" w:type="dxa"/><w:right w:w="130" w:type="dxa"/>` +
        `</w:tblCellMar>` +
        `</w:tblPr>` +
        `<w:tblGrid>${tblGrid}</w:tblGrid>` +
        xmlRows.join('') +
        `</w:tbl>` +
        (!captionTop && captionPara ? captionPara : buildParagraphXml('', { spacingBefore: 0, spacingAfter: 120 }))
      );
    }

    convertAlert(alertEl, context) {
      let alertType = 'note';
      for (const key of Object.keys(ALERT_THEMES)) {
        if (alertEl.classList.contains(`markdown-alert-${key}`) || alertEl.classList.contains(`pmd-dir-${key}`)) {
          alertType = key;
          break;
        }
      }

      const theme = ALERT_THEMES[alertType];
      const boxIndent = context.indentLeft || 0;
      const boxWidth = Math.max(2000, context.availableWidthTwips - boxIndent);
      const innerWidth = Math.max(1200, boxWidth - 380);

      const titleRun = buildRunXml(`${theme.icon} ${theme.title}`, {
        bold: true,
        color: theme.color,
        fontSizeHalfPt: 20
      });
      const titlePara = buildParagraphXml(titleRun, {
        keepNext: true,
        spacingBefore: 0,
        spacingAfter: 80,
        lineSpacing: 260
      });

      const bodyHost = alertEl.querySelector('.markdown-alert-content') || alertEl;
      const bodyChildNodes = Array.from(bodyHost.childNodes).filter(n =>
        !(n.nodeType === Node.ELEMENT_NODE && n.classList && n.classList.contains('pmd-directive-title'))
      );
      const bodyBlocks = this.convertNodes(bodyChildNodes, {
        availableWidthTwips: innerWidth,
        indentLeft: 0,
        inTableCell: true,
        inlineStyle: { color: '1E293B', fontSizeHalfPt: 20 }
      });

      let cellContent = titlePara + bodyBlocks.join('');
      if (cellContent.endsWith('</w:tbl>')) cellContent += '<w:p/>';

      const cantSplit = (alertEl.textContent || '').length < 1800 ? '<w:cantSplit/>' : '';
      const tblInd = boxIndent > 0 ? `<w:tblInd w:w="${boxIndent}" w:type="dxa"/>` : '';

      return (
        `<w:tbl>` +
        `<w:tblPr>` +
        `<w:tblW w:w="${boxWidth}" w:type="dxa"/>` +
        tblInd +
        `<w:tblBorders>` +
        `<w:top w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/>` +
        `<w:left w:val="single" w:sz="24" w:space="0" w:color="${theme.border}"/>` +
        `</w:tblBorders>` +
        `<w:tblLayout w:type="fixed"/>` +
        `<w:tblCellMar>` +
        `<w:top w:w="130" w:type="dxa"/><w:left w:w="200" w:type="dxa"/>` +
        `<w:bottom w:w="130" w:type="dxa"/><w:right w:w="160" w:type="dxa"/>` +
        `</w:tblCellMar>` +
        `</w:tblPr>` +
        `<w:tblGrid><w:gridCol w:w="${boxWidth}"/></w:tblGrid>` +
        `<w:tr><w:trPr>${cantSplit}</w:trPr>` +
        `<w:tc><w:tcPr><w:tcW w:w="${boxWidth}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${theme.fill}"/></w:tcPr>` +
        cellContent +
        `</w:tc></w:tr></w:tbl>` +
        buildParagraphXml('', { spacingBefore: 0, spacingAfter: 120 })
      );
    }

    convertBlockquote(quoteEl, context) {
      const boxIndent = context.indentLeft || 0;
      const boxWidth = Math.max(2000, context.availableWidthTwips - boxIndent);
      const innerWidth = Math.max(1200, boxWidth - 380);

      const innerBlocks = this.convertNodes(quoteEl.childNodes, {
        availableWidthTwips: innerWidth,
        indentLeft: 0,
        inTableCell: true,
        inlineStyle: { color: '334155', fontSizeHalfPt: 21 }
      });

      let cellContent = innerBlocks.join('');
      if (!cellContent || cellContent.endsWith('</w:tbl>')) cellContent += '<w:p/>';

      const lineCount = (quoteEl.textContent || '').split('\n').length;
      const cantSplit = lineCount <= 15 && (quoteEl.textContent || '').length < 1500 ? '<w:cantSplit/>' : '';
      const tblInd = boxIndent > 0 ? `<w:tblInd w:w="${boxIndent}" w:type="dxa"/>` : '';

      return (
        `<w:tbl>` +
        `<w:tblPr>` +
        `<w:tblW w:w="${boxWidth}" w:type="dxa"/>` +
        tblInd +
        `<w:tblBorders>` +
        `<w:top w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/>` +
        `<w:left w:val="single" w:sz="24" w:space="0" w:color="2563EB"/>` +
        `</w:tblBorders>` +
        `<w:tblLayout w:type="fixed"/>` +
        `<w:tblCellMar>` +
        `<w:top w:w="120" w:type="dxa"/><w:left w:w="200" w:type="dxa"/>` +
        `<w:bottom w:w="120" w:type="dxa"/><w:right w:w="160" w:type="dxa"/>` +
        `</w:tblCellMar>` +
        `</w:tblPr>` +
        `<w:tblGrid><w:gridCol w:w="${boxWidth}"/></w:tblGrid>` +
        `<w:tr><w:trPr>${cantSplit}</w:trPr>` +
        `<w:tc><w:tcPr><w:tcW w:w="${boxWidth}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/></w:tcPr>` +
        cellContent +
        `</w:tc></w:tr></w:tbl>` +
        buildParagraphXml('', { spacingBefore: 0, spacingAfter: 120 })
      );
    }

    /**
     * Collect syntax-highlighted token segments split into line arrays,
     * preserving nested <span> hljs token colors across line boundaries.
     */
    collectCodeLines(codeEl) {
      const lines = [[]];

      const walk = (nodes, style) => {
        for (const node of Array.from(nodes)) {
          if (node.nodeType === Node.TEXT_NODE) {
            const parts = node.nodeValue.replace(/\r/g, '').split('\n');
            parts.forEach((part, idx) => {
              if (idx > 0) lines.push([]);
              if (part.length > 0) {
                lines[lines.length - 1].push({ text: part, style });
              }
            });
          } else if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.tagName === 'BR') {
              lines.push([]);
            } else {
              const nextStyle = extractHljsStyle(node, style);
              walk(node.childNodes, nextStyle);
            }
          }
        }
      };

      walk(codeEl.childNodes, {
        font: 'Consolas',
        fontSizeHalfPt: 18,
        color: '1E293B'
      });

      // Trim trailing empty line caused by final newline inside <pre><code>
      if (lines.length > 1 && lines[lines.length - 1].length === 0) {
        lines.pop();
      }
      return lines;
    }

    convertCodeBlock(el, context) {
      const isWrapper = el.classList.contains('code-block-wrapper');
      const headerLabelEl = isWrapper ? el.querySelector('.code-block-header span') : null;
      const lang = headerLabelEl ? headerLabelEl.textContent.trim() : '';
      const codeEl = el.querySelector('pre code') || el.querySelector('pre') || el;

      const boxIndent = context.indentLeft || 0;
      const boxWidth = Math.max(2000, context.availableWidthTwips - boxIndent);
      const codeLines = this.collectCodeLines(codeEl);
      const lineParas = codeLines.map(segments => {
        const runs = segments.map(seg => buildRunXml(seg.text, seg.style)).join('');
        return buildParagraphXml(runs, { spacingBefore: 0, spacingAfter: 20, lineSpacing: 260 });
      });

      const codeCellContent = lineParas.length > 0 ? lineParas.join('') : '<w:p/>';
      const cantSplitBody = codeLines.length <= 35 ? '<w:cantSplit/>' : '';
      const tblInd = boxIndent > 0 ? `<w:tblInd w:w="${boxIndent}" w:type="dxa"/>` : '';

      let rowsXml = '';
      if (lang) {
        const headerRun = buildRunXml(lang, {
          font: 'Consolas',
          fontSizeHalfPt: 17,
          bold: true,
          color: '475569'
        });
        const headerPara = buildParagraphXml(headerRun, {
          keepNext: true,
          spacingBefore: 0,
          spacingAfter: 0,
          lineSpacing: 240
        });
        rowsXml +=
          `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>` +
          `<w:tc><w:tcPr><w:tcW w:w="${boxWidth}" w:type="dxa"/>` +
          `<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>` +
          `<w:tcMar><w:top w:w="70" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/></w:tcMar>` +
          `</w:tcPr>${headerPara}</w:tc></w:tr>`;
      }

      rowsXml +=
        `<w:tr><w:trPr>${cantSplitBody}</w:trPr>` +
        `<w:tc><w:tcPr><w:tcW w:w="${boxWidth}" w:type="dxa"/>` +
        `<w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/>` +
        `</w:tcPr>${codeCellContent}</w:tc></w:tr>`;

      return (
        `<w:tbl>` +
        `<w:tblPr>` +
        `<w:tblW w:w="${boxWidth}" w:type="dxa"/>` +
        tblInd +
        `<w:tblBorders>` +
        `<w:top w:val="single" w:sz="6" w:space="0" w:color="E2E8F0"/>` +
        `<w:left w:val="single" w:sz="6" w:space="0" w:color="E2E8F0"/>` +
        `<w:bottom w:val="single" w:sz="6" w:space="0" w:color="E2E8F0"/>` +
        `<w:right w:val="single" w:sz="6" w:space="0" w:color="E2E8F0"/>` +
        `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>` +
        `</w:tblBorders>` +
        `<w:tblLayout w:type="fixed"/>` +
        `<w:tblCellMar>` +
        `<w:top w:w="110" w:type="dxa"/><w:left w:w="150" w:type="dxa"/>` +
        `<w:bottom w:w="110" w:type="dxa"/><w:right w:w="150" w:type="dxa"/>` +
        `</w:tblCellMar>` +
        `</w:tblPr>` +
        `<w:tblGrid><w:gridCol w:w="${boxWidth}"/></w:tblGrid>` +
        rowsXml +
        `</w:tbl>` +
        buildParagraphXml('', { spacingBefore: 0, spacingAfter: 120 })
      );
    }

    convertFigure(figEl, context) {
      const blocks = [];
      const img = figEl.querySelector('img');
      const caption = figEl.querySelector('figcaption');

      if (img) {
        const imgRun = this.buildImageRunXml(img, context.availableWidthTwips);
        blocks.push(
          buildParagraphXml(imgRun, {
            jc: 'center',
            keepNext: Boolean(caption),
            spacingBefore: 80,
            spacingAfter: caption ? 60 : 140
          })
        );
      }

      if (caption) {
        const capRuns = this.convertInlineNodes(
          caption.childNodes,
          this.createInlineState({ italic: true, color: '64748B', fontSizeHalfPt: 18 })
        );
        if (capRuns) {
          blocks.push(
            buildParagraphXml(capRuns, {
              jc: 'center',
              spacingBefore: 0,
              spacingAfter: 140
            })
          );
        }
      }

      return blocks;
    }

    buildFromRoot(root) {
      this.bodyParts = this.convertNodes(root.childNodes, {
        availableWidthTwips: CONTENT_W_TWIPS,
        indentLeft: 0,
        inTableCell: false,
        listLevel: 0
      });
      if (this.bodyParts.length === 0) {
        this.bodyParts.push('<w:p/>');
      }
    }

    buildContentTypesXml() {
      const extraDefaults = [];
      if (this.imageExtensions.has('png')) {
        extraDefaults.push('<Default Extension="png" ContentType="image/png"/>');
      }
      if (this.imageExtensions.has('jpg')) {
        extraDefaults.push('<Default Extension="jpg" ContentType="image/jpeg"/>');
      }

      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        extraDefaults.join('') +
        `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
        `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
        `<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>` +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
        `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
        `</Types>`
      );
    }

    buildRootRelsXml() {
      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
        `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
        `</Relationships>`
      );
    }

    buildCorePropsXml() {
      const iso = new Date().toISOString();
      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
        `xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ` +
        `xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
        `<dc:title>${escapeXml(this.title)}</dc:title>` +
        `<dc:creator>novaMD</dc:creator>` +
        `<cp:lastModifiedBy>novaMD</cp:lastModifiedBy>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>` +
        `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>` +
        `</cp:coreProperties>`
      );
    }

    buildAppPropsXml() {
      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
        `<Application>novaMD ${escapeXml(this.version)}</Application>` +
        `</Properties>`
      );
    }

    buildDocumentRelsXml() {
      const items = [
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>'
      ];

      for (const rel of this.rels) {
        const mode = rel.targetMode ? ` TargetMode="${rel.targetMode}"` : '';
        items.push(
          `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${escapeXml(rel.target)}"${mode}/>`
        );
      }

      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        items.join('') +
        `</Relationships>`
      );
    }

    buildSettingsXml() {
      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
        `<w:displayBackgroundShape/>` +
        `<w:defaultTabStop w:val="720"/>` +
        `<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word/2013/wordml" w:val="15"/></w:compat>` +
        `</w:settings>`
      );
    }

    buildStylesXml() {
      const headingDefs = [
        { id: 'Heading1', name: 'heading 1', sz: 40, before: 240, after: 120, color: '000000', bdr: true, lvl: 0 },
        { id: 'Heading2', name: 'heading 2', sz: 31, before: 220, after: 100, color: '000000', bdr: true, lvl: 1 },
        { id: 'Heading3', name: 'heading 3', sz: 26, before: 180, after: 80, color: '000000', bdr: false, lvl: 2 },
        { id: 'Heading4', name: 'heading 4', sz: 23, before: 160, after: 60, color: '000000', bdr: false, lvl: 3 },
        { id: 'Heading5', name: 'heading 5', sz: 21, before: 140, after: 60, color: '000000', bdr: false, lvl: 4 },
        { id: 'Heading6', name: 'heading 6', sz: 20, before: 140, after: 60, color: '475569', bdr: false, lvl: 5 }
      ];

      const headingsXml = headingDefs.map(h => {
        const borderXml = h.bdr
          ? `<w:pBdr><w:bottom w:val="single" w:sz="${h.id === 'Heading1' ? 10 : 6}" w:space="4" w:color="E2E8F0"/></w:pBdr>`
          : '';
        return (
          `<w:style w:type="paragraph" w:styleId="${h.id}">` +
          `<w:name w:val="${h.name}"/>` +
          `<w:basedOn w:val="Normal"/>` +
          `<w:next w:val="Normal"/>` +
          `<w:qFormat/>` +
          `<w:pPr><w:keepNext/><w:keepLines/>${borderXml}<w:spacing w:before="${h.before}" w:after="${h.after}"/><w:outlineLvl w:val="${h.lvl}"/></w:pPr>` +
          `<w:rPr><w:b/><w:color w:val="${h.color}"/><w:sz w:val="${h.sz}"/><w:szCs w:val="${h.sz}"/></w:rPr>` +
          `</w:style>`
        );
      }).join('');

      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
        `<w:docDefaults>` +
        `<w:rPrDefault><w:rPr>` +
        `<w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:cs="Segoe UI"/>` +
        `<w:color w:val="111111"/><w:sz w:val="21"/><w:szCs w:val="21"/>` +
        `</w:rPr></w:rPrDefault>` +
        `<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>` +
        `</w:docDefaults>` +
        `<w:style w:type="paragraph" w:default="1" w:styleId="Normal">` +
        `<w:name w:val="Normal"/><w:qFormat/>` +
        `<w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:cs="Segoe UI"/><w:color w:val="111111"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>` +
        `</w:style>` +
        headingsXml +
        `<w:style w:type="paragraph" w:styleId="ListParagraph">` +
        `<w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/>` +
        `<w:pPr><w:ind w:left="420"/></w:pPr>` +
        `</w:style>` +
        `<w:style w:type="character" w:styleId="Hyperlink">` +
        `<w:name w:val="Hyperlink"/><w:rPr><w:color w:val="2563EB"/><w:u w:val="single"/></w:rPr>` +
        `</w:style>` +
        `<w:style w:type="character" w:styleId="CodeChar">` +
        `<w:name w:val="Code Inline"/>` +
        `<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:color w:val="0F172A"/><w:sz w:val="19"/><w:szCs w:val="19"/><w:bdr w:val="single" w:sz="4" w:space="1" w:color="E2E8F0"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:rPr>` +
        `</w:style>` +
        `<w:style w:type="table" w:styleId="TableGrid">` +
        `<w:name w:val="Table Grid"/>` +
        `<w:tblPr><w:tblBorders>` +
        `<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>` +
        `</w:tblBorders></w:tblPr>` +
        `</w:style>` +
        `</w:styles>`
      );
    }

    buildNumberingXml() {
      const bulletGlyphs = ['\u2022', '\u25E6', '\u25AA'];
      const bulletLevels = [];
      for (let i = 0; i < 9; i++) {
        const glyph = bulletGlyphs[i % bulletGlyphs.length];
        const left = 420 + i * 360;
        bulletLevels.push(
          `<w:lvl w:ilvl="${i}">` +
          `<w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${glyph}"/><w:lvlJc w:val="left"/>` +
          `<w:pPr><w:ind w:left="${left}" w:hanging="260"/></w:pPr>` +
          `<w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:cs="Segoe UI"/></w:rPr>` +
          `</w:lvl>`
        );
      }

      const orderedFmts = ['decimal', 'lowerLetter', 'lowerRoman'];
      const orderedLevels = [];
      for (let i = 0; i < 9; i++) {
        const fmt = orderedFmts[i % orderedFmts.length];
        const left = 420 + i * 360;
        orderedLevels.push(
          `<w:lvl w:ilvl="${i}">` +
          `<w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="%${i + 1}."/><w:lvlJc w:val="left"/>` +
          `<w:pPr><w:ind w:left="${left}" w:hanging="260"/></w:pPr>` +
          `</w:lvl>`
        );
      }

      const numInstances = ['<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'];
      for (const ol of this.orderedLists) {
        numInstances.push(
          `<w:num w:numId="${ol.numId}">` +
          `<w:abstractNumId w:val="1"/>` +
          `<w:lvlOverride w:ilvl="${ol.ilvl}"><w:startOverride w:val="${ol.start}"/></w:lvlOverride>` +
          `</w:num>`
        );
      }

      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
        `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${bulletLevels.join('')}</w:abstractNum>` +
        `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${orderedLevels.join('')}</w:abstractNum>` +
        numInstances.join('') +
        `</w:numbering>`
      );
    }

    buildDocumentXml() {
      return (
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
        `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
        `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
        `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
        `xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<w:body>` +
        this.bodyParts.join('') +
        `<w:sectPr>` +
        `<w:pgSz w:w="${PAGE_W_TWIPS}" w:h="${PAGE_H_TWIPS}"/>` +
        `<w:pgMar w:top="${MARGIN_TWIPS}" w:right="${MARGIN_TWIPS}" w:bottom="${MARGIN_TWIPS}" w:left="${MARGIN_TWIPS}" w:header="708" w:footer="708" w:gutter="0"/>` +
        `</w:sectPr>` +
        `</w:body></w:document>`
      );
    }

    async buildZipBlob() {
      const zip = new ZipBuilder();
      await zip.addFile('[Content_Types].xml', this.buildContentTypesXml());
      await zip.addFile('_rels/.rels', this.buildRootRelsXml());
      await zip.addFile('docProps/core.xml', this.buildCorePropsXml());
      await zip.addFile('docProps/app.xml', this.buildAppPropsXml());
      await zip.addFile('word/_rels/document.xml.rels', this.buildDocumentRelsXml());
      await zip.addFile('word/styles.xml', this.buildStylesXml());
      await zip.addFile('word/numbering.xml', this.buildNumberingXml());
      await zip.addFile('word/settings.xml', this.buildSettingsXml());
      await zip.addFile('word/document.xml', this.buildDocumentXml());

      for (const media of this.mediaFiles) {
        await zip.addFile(media.path, media.bytes);
      }

      return zip.buildBlob();
    }
  }

  function prepareDocxClone(sourceElement) {
    const root = document.createElement('div');
    root.innerHTML = sourceElement.innerHTML;

    // Sync live task checkbox states into cloned DOM
    const srcCheckboxes = sourceElement.querySelectorAll('input[type="checkbox"]');
    const dstCheckboxes = root.querySelectorAll('input[type="checkbox"]');
    srcCheckboxes.forEach((srcChk, idx) => {
      const dstChk = dstCheckboxes[idx];
      if (!dstChk) return;
      dstChk.checked = srcChk.checked;
      if (srcChk.checked) dstChk.setAttribute('checked', 'checked');
      else dstChk.removeAttribute('checked');
    });

    // Strip non-document copy UI buttons
    root.querySelectorAll('.copy-code-btn').forEach(el => el.remove());

    // Keep references to live preview images so naturalWidth/canvas pixels remain accessible
    const srcImgs = sourceElement.querySelectorAll('img');
    const dstImgs = root.querySelectorAll('img');
    dstImgs.forEach((dstImg, idx) => {
      const srcImg = srcImgs[idx];
      if (!srcImg) return;
      if (srcImg.naturalWidth > 0 && srcImg.naturalHeight > 0) {
        dstImg.setAttribute('data-natural-width', String(srcImg.naturalWidth));
        dstImg.setAttribute('data-natural-height', String(srcImg.naturalHeight));
      }
      const rawSrc = (dstImg.getAttribute('src') || '').trim();
      const isDirectRasterData = /^data:image\/(png|jpeg|jpg);base64,/i.test(rawSrc);
      if (srcImg.complete && srcImg.naturalWidth > 0 && !isDirectRasterData) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = srcImg.naturalWidth;
          canvas.height = srcImg.naturalHeight;
          canvas.getContext('2d').drawImage(srcImg, 0, 0);
          dstImg.setAttribute('src', canvas.toDataURL('image/png'));
        } catch (err) {
          // Cross-origin image cannot be read cleanly; leave alt fallback
        }
      }
    });

    // Copy rendered table column widths from live DOM onto cloned tables
    const srcTables = sourceElement.querySelectorAll('table');
    const dstTables = root.querySelectorAll('table');
    dstTables.forEach((dstTbl, idx) => {
      const srcTbl = srcTables[idx];
      if (!srcTbl) return;
      const srcRow =
        srcTbl.querySelector('thead tr:first-child') ||
        srcTbl.querySelector('tbody tr:first-child') ||
        srcTbl.querySelector('tr:first-child');
      const dstRow =
        dstTbl.querySelector('thead tr:first-child') ||
        dstTbl.querySelector('tbody tr:first-child') ||
        dstTbl.querySelector('tr:first-child');
      if (srcRow && dstRow && srcRow.children.length === dstRow.children.length) {
        Array.from(srcRow.children).forEach((srcCell, cIdx) => {
          const w = srcCell.getBoundingClientRect().width;
          if (w > 0) {
            dstRow.children[cIdx].style.width = `${w}px`;
          }
        });
      }
    });

    return root;
  }

  class DocxExporter {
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
     * Get clean DOCX base filename
     */
    getDocxFileName() {
      const name = this.getFileName ? this.getFileName() : 'document';
      const baseName = name.replace(/\.(md|markdown|pmd|txt|docx|pdf)$/i, '');
      return `${baseName || 'document'}.docx`;
    }

    /**
     * Build and download a native OOXML (.docx) file directly in the browser.
     */
    async exportDocx() {
      if (this.isExporting) return;
      this.isExporting = true;
      if (this.onStatus) this.onStatus('Generating DOCX, please wait...', 'info');

      const docxFileName = this.getDocxFileName();

      try {
        await waitForImages(this.previewElement);
        const cloneRoot = prepareDocxClone(this.previewElement);
        const builder = new DocxBuilder(
          docxFileName.replace(/\.docx$/i, ''),
          window.APP_VERSION || '0.41'
        );
        builder.buildFromRoot(cloneRoot);

        const blob = await builder.buildZipBlob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = docxFileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();

        setTimeout(() => {
          URL.revokeObjectURL(url);
          if (link.parentNode) link.parentNode.removeChild(link);
        }, 1000);

        if (this.onStatus) {
          this.onStatus(`DOCX exported: "${docxFileName}"`, 'success');
        }
      } catch (err) {
        console.error('DOCX generation error:', err);
        if (this.onStatus) {
          this.onStatus(`Failed to generate DOCX: ${err.message}`, 'error');
        }
      } finally {
        this.isExporting = false;
      }
    }
  }

  window.DocxExporter = DocxExporter;
})();

/**
 * Portable Markdown (PMD 0.1) Engine & Exporter
 * Implements PMD 0.1 container parsing, validation, exact rational table formula
 * verification, LAYOUT.md scoped styling, body/comments/form rendering, and GFM->PMD export.
 * Spec: https://github.com/portable-markdown/spec
 */

(function(globalScope) {
  'use strict';

  const PMD_HEADER_RE = /^(?:\uFEFF)?%PMD-(\d+)\.(\d+)(?:\r?\n|$)/;
  const SECTION_MARKER_RE = /^%PMD:([a-z]+)(?:\s+(.*))?$/;
  const KEY_RE = /^[a-z][a-z0-9-]*$/;
  const ASSET_ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
  const IDENT_RE = /^[a-z][a-z0-9_]*$/;
  const DIRECTIVE_NAME_RE = /^[a-z][a-z0-9-]*$/;
  const LANG_TAG_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*$/;
  const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
  const NUMBER_CELL_RE = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]{1,9})?$/;

  const SECTION_ORDER = ['meta', 'body', 'style', 'asset', 'layout', 'form', 'comments', 'signature', 'end'];
  const SINGLETON_META_KEYS = new Set(['title', 'date', 'lang', 'subject']);
  const RESERVED_ELEMENTS = new Set([
    'body', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'pre', 'blockquote',
    'ul', 'ol', 'li', 'table', 'tr', 'th', 'td', 'caption', 'hr',
    'em', 'strong', 'code', 'a', 'img', 'field', 'check', 'choice', 'page'
  ]);

  const ALLOWED_CSS_PROPS = new Set([
    'font-family', 'font-size', 'font-weight', 'font-style', 'font-feature-settings',
    'line-height', 'color', 'direction', 'text-align', 'text-indent', 'text-decoration',
    'list-style-type', 'background-color', 'margin', 'margin-top', 'margin-bottom',
    'margin-inline-start', 'margin-inline-end', 'margin-left', 'margin-right',
    'padding', 'padding-top', 'padding-bottom', 'padding-inline-start', 'padding-inline-end',
    'padding-left', 'padding-right', 'border', 'border-top', 'border-bottom',
    'border-inline-start', 'border-inline-end', 'border-left', 'border-right',
    'width', 'height', 'columns', 'column-gap', 'orphans', 'widows',
    'break-before', 'break-after', 'break-inside',
    'number-decimal', 'number-group', 'number-minus'
  ]);

  const SAFE_FONT_TYPES = new Set(['font/ttf', 'font/otf', 'font/woff', 'font/woff2', 'application/font-woff']);
  const SAFE_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/svg+xml']);
  const FORBIDDEN_ATTR_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  const TEN_18 = 1000000000000000000n;

  function toSafeDomId(id) {
    return `pmd-id-${String(id == null ? '' : id)}`;
  }

  function createNonce() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(2);
      crypto.getRandomValues(buf);
      return buf[0].toString(36) + buf[1].toString(36);
    }
    return Math.floor(Math.random() * 1e9).toString(36) + Date.now().toString(36);
  }

  function escapeHtml(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function gcdBigInt(a, b) {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) {
      const t = x % y;
      x = y;
      y = t;
    }
    return x === 0n ? 1n : x;
  }

  function normFrac(num, den) {
    if (den === 0n) return null;
    if (num === 0n) return [0n, 1n];
    let n = num;
    let d = den;
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = gcdBigInt(n, d);
    n /= g;
    d /= g;
    const absN = n < 0n ? -n : n;
    if (absN >= TEN_18 || d >= TEN_18) return { overflow: true };
    return [n, d];
  }

  function pow10BigInt(exp) {
    let res = 1n;
    for (let i = 0; i < exp; i++) res *= 10n;
    return res;
  }

  /**
   * Parse YYYY-MM-DD[THH:MM:SS(Z|+HH:MM|-HH:MM)] and validate calendar date.
   */
  function isValidPmdDate(str) {
    if (typeof str !== 'string') return false;
    const m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2}))?$/);
    if (!m) return false;
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (month < 1 || month > 12 || day < 1) return false;
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
    const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (day > daysInMonth[month - 1]) return false;

    if (m[4] !== undefined) {
      const hh = parseInt(m[4], 10);
      const mm = parseInt(m[5], 10);
      const ss = parseInt(m[6], 10);
      if (hh > 23 || mm > 59 || ss > 59) return false;
      if (m[7] !== 'Z') {
        const tzParts = m[7].slice(1).split(':');
        const tzh = parseInt(tzParts[0], 10);
        const tzm = parseInt(tzParts[1], 10);
        if (tzh > 23 || tzm > 59) return false;
      }
    }
    return true;
  }

  function isValidLangTag(str) {
    return typeof str === 'string' && LANG_TAG_RE.test(str);
  }

  function isValidBase64(str) {
    const cleaned = String(str || '').replace(/[\r\n]/g, '');
    if (!cleaned) return false;
    if (cleaned.length % 4 !== 0) return false;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return false;
    const eqIdx = cleaned.indexOf('=');
    if (eqIdx !== -1 && eqIdx < cleaned.length - 2) return false;
    if (eqIdx !== -1 && cleaned.slice(eqIdx).includes('A')) return false;
    return /^[A-Za-z0-9+/]*={0,2}$/.test(cleaned);
  }

  function decodeBase64ToBytes(b64) {
    const cleaned = String(b64 || '').replace(/[\r\n]/g, '');
    if (typeof atob === 'function') {
      const bin = atob(cleaned);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(cleaned, 'base64'));
    }
    return new Uint8Array(0);
  }

  function decodeBase64ToUtf8(b64) {
    const bytes = decodeBase64ToBytes(b64);
    if (typeof TextDecoder === 'function') {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('utf8');
    }
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function encodeUtf8ToBase64(str) {
    if (typeof Buffer !== 'undefined' && typeof btoa !== 'function') {
      return Buffer.from(String(str), 'utf8').toString('base64');
    }
    const bytes = new TextEncoder().encode(String(str));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function wrapBase64(b64, width = 76) {
    const clean = String(b64 || '').replace(/[\r\n\s]/g, '');
    if (!clean) return '';
    const chunks = [];
    for (let i = 0; i < clean.length; i += width) {
      chunks.push(clean.slice(i, i + width));
    }
    return chunks.join('\n');
  }

  /**
   * Unescape \%PMD: lines per PMD Section 2 / 3.1 (drop one leading backslash).
   */
  function unescapePmdBodyLines(text) {
    return String(text || '').replace(/^(\\+)(%PMD:)/gm, (_, slashes, marker) => {
      return slashes.slice(1) + marker;
    });
  }

  /**
   * Escape lines starting with optional backslashes followed by %PMD: for serialization.
   */
  function escapePmdContentLines(text) {
    return String(text || '').replace(/^(\\?)(%PMD:)/gm, (m) => '\\' + m)
      .replace(/^(\\+)(%PMD:)/gm, (_, slashes, marker) => {
        // Avoid double-escaping if line already matched above
        return slashes + marker;
      });
  }

  function escapeForSerialize(text) {
    return String(text || '')
      .split('\n')
      .map(line => (/^\\*%PMD:/.test(line) ? '\\' + line : line))
      .join('\n');
  }

  /**
   * Parse an attribute block string: {#id .cls1 .cls2 key=val key="quoted \"v\\"}
   * Expects str starting with '{' and ending with '}'.
   */
  function parseAttributes(raw) {
    const result = { id: null, classes: [], attrs: Object.create(null), order: [], valid: false };
    if (typeof raw !== 'string') return result;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return result;
    const inner = trimmed.slice(1, -1);
    let i = 0;
    const len = inner.length;
    const seenKeys = new Set();

    const skipWs = () => {
      while (i < len && (inner[i] === ' ' || inner[i] === '\t')) i++;
    };

    skipWs();
    while (i < len) {
      const ch = inner[i];
      if (ch === '#') {
        i++;
        const start = i;
        while (i < len && !/[\s{}]/.test(inner[i])) i++;
        const idVal = inner.slice(start, i);
        if (!idVal || result.id !== null) return result;
        result.id = idVal;
      } else if (ch === '.') {
        i++;
        const start = i;
        while (i < len && !/[\s{}]/.test(inner[i])) i++;
        const clsVal = inner.slice(start, i);
        if (!clsVal) return result;
        result.classes.push(clsVal);
      } else {
        const keyStart = i;
        while (i < len && /[a-zA-Z0-9_-]/.test(inner[i])) i++;
        const key = inner.slice(keyStart, i);
        if (!key || FORBIDDEN_ATTR_KEYS.has(key) || i >= len || inner[i] !== '=' || seenKeys.has(key)) {
          return result;
        }
        seenKeys.add(key);
        i++; // skip '='
        if (i >= len) return result;

        let val = '';
        if (inner[i] === '"') {
          i++;
          let closed = false;
          while (i < len) {
            if (inner[i] === '\\' && i + 1 < len && (inner[i + 1] === '"' || inner[i + 1] === '\\')) {
              val += inner[i + 1];
              i += 2;
            } else if (inner[i] === '"') {
              closed = true;
              i++;
              break;
            } else {
              val += inner[i];
              i++;
            }
          }
          if (!closed) return result;
        } else {
          const valStart = i;
          while (i < len && !/[\s"{}]/.test(inner[i])) i++;
          val = inner.slice(valStart, i);
          if (!val) return result;
        }
        result.attrs[key] = val;
        result.order.push(key);
      }
      if (i < len && inner[i] !== ' ' && inner[i] !== '\t') {
        return result;
      }
      skipWs();
    }

    result.valid = true;
    return result;
  }

  /**
   * Find a balanced attribute block at the end of a line or starting at startIdx.
   * Respects double quotes and \" / \\ escapes.
   */
  function findAttrBlockEnd(str, startIdx) {
    if (str[startIdx] !== '{') return -1;
    let inQuote = false;
    for (let i = startIdx + 1; i < str.length; i++) {
      const ch = str[i];
      if (inQuote) {
        if (ch === '\\' && i + 1 < str.length) {
          i++;
        } else if (ch === '"') {
          inQuote = false;
        }
      } else {
        if (ch === '"') {
          inQuote = true;
        } else if (ch === '}') {
          return i;
        }
      }
    }
    return -1;
  }

  function serializeAttributes(spec) {
    if (!spec) return '';
    const parts = [];
    if (spec.id) parts.push(`#${spec.id}`);
    if (Array.isArray(spec.classes)) {
      spec.classes.forEach(c => {
        if (c) parts.push(`.${c}`);
      });
    }
    if (spec.attrs) {
      const keys = Array.isArray(spec.order) && spec.order.length > 0
        ? spec.order.filter(k => Object.prototype.hasOwnProperty.call(spec.attrs, k))
        : Object.keys(spec.attrs);
      Object.keys(spec.attrs).forEach(k => {
        if (!keys.includes(k)) keys.push(k);
      });
      keys.forEach(k => {
        const v = String(spec.attrs[k]);
        if (/[\s"{}]/.test(v) || v === '') {
          const escaped = v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          parts.push(`${k}="${escaped}"`);
        } else {
          parts.push(`${k}=${v}`);
        }
      });
    }
    return parts.length ? `{${parts.join(' ')}}` : '';
  }

  /**
   * Split pipe row into raw cell strings (handling \| escape).
   */
  function splitPipeRow(line) {
    const trimmed = line.trim();
    // Extract optional trailing attr block for data rows
    let rowWithoutAttr = trimmed;
    let attrRaw = null;
    if (!trimmed.endsWith('|')) {
      const lastPipe = trimmed.lastIndexOf('|');
      if (lastPipe !== -1) {
        const tail = trimmed.slice(lastPipe + 1).trim();
        if (tail.startsWith('{') && tail.endsWith('}')) {
          rowWithoutAttr = trimmed.slice(0, lastPipe + 1);
          attrRaw = tail;
        }
      }
    }

    if (!rowWithoutAttr.startsWith('|') || !rowWithoutAttr.endsWith('|') || rowWithoutAttr.length < 2) {
      return null;
    }

    const inner = rowWithoutAttr.slice(1, -1);
    const cells = [];
    let current = '';
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === '\\' && i + 1 < inner.length && inner[i + 1] === '|') {
        current += '\\|';
        i++;
      } else if (inner[i] === '|') {
        cells.push(current.trim());
        current = '';
      } else {
        current += inner[i];
      }
    }
    cells.push(current.trim());
    return { cells, attrRaw };
  }

  function isDelimiterRow(cells) {
    if (!cells || cells.length === 0) return false;
    return cells.every(c => /^:?-+:?$/.test(c.trim()));
  }

  function getDelimiterAlignments(cells) {
    return cells.map(c => {
      const s = c.trim();
      const left = s.startsWith(':');
      const right = s.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      return 'left';
    });
  }

  /**
   * Format a strict PMD number string (1234.56) strictly or with style decimal/group/minus marks.
   */
  function formatNumberForDisplay(raw, numStyle) {
    if (!raw || !NUMBER_CELL_RE.test(raw)) return raw;
    if (!numStyle) return raw;
    const decMark = numStyle.decimal || '.';
    const grpMark = numStyle.group === 'none' ? '' : (numStyle.group || '');
    const minusMark = numStyle.minus || '-';

    const negative = raw.startsWith('-');
    const unsigned = negative ? raw.slice(1) : raw;
    const dotIdx = unsigned.indexOf('.');
    const intPart = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
    const fracPart = dotIdx === -1 ? '' : unsigned.slice(dotIdx + 1);

    let formattedInt = intPart;
    if (grpMark && intPart.length > 3) {
      formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, grpMark);
    }

    const prefix = negative ? minusMark : '';
    return fracPart ? `${prefix}${formattedInt}${decMark}${fracPart}` : `${prefix}${formattedInt}`;
  }

  /**
   * Parse strict PMD number cell string to exact BigInt fraction [num, den] or null if empty,
   * or { invalid: true } if invalid format.
   */
  function parsePmdNumberToFraction(raw, expectedDecimals) {
    const s = String(raw == null ? '' : raw).trim();
    if (s === '') return null;
    if (!NUMBER_CELL_RE.test(s)) return { invalid: true };
    if (s.startsWith('-0') && /^-(?:0+)(?:\.0+)?$/.test(s)) return { invalid: true };

    const negative = s.startsWith('-');
    const unsigned = negative ? s.slice(1) : s;
    const dotIdx = unsigned.indexOf('.');
    const intStr = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
    const fracStr = dotIdx === -1 ? '' : unsigned.slice(dotIdx + 1);

    const totalDigits = intStr.length + fracStr.length;
    if (totalDigits > 18) return { invalid: true };
    if (expectedDecimals !== undefined && expectedDecimals !== null) {
      if (expectedDecimals === 0 && dotIdx !== -1) return { invalid: true };
      if (expectedDecimals > 0 && fracStr.length !== expectedDecimals) return { invalid: true };
    }

    const combined = BigInt(intStr + fracStr);
    const den = pow10BigInt(fracStr.length);
    return normFrac(negative ? -combined : combined, den);
  }

  /**
   * Round BigInt fraction half-away-from-zero to `decimals` places and format as canonical PMD string.
   */
  function formatFractionHalfAway(frac, decimals) {
    const [num, den] = frac;
    const negative = num < 0n;
    const absNum = negative ? -num : num;
    const scale = pow10BigInt(decimals);
    const scaledNum = absNum * scale;
    const q = scaledNum / den;
    const r = scaledNum % den;
    const rounded = (r * 2n >= den) ? (q + 1n) : q;
    if (rounded === 0n) {
      return decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0';
    }
    const str = rounded.toString();
    if (str.length > 18) return { overflow: true };
    if (decimals === 0) {
      return (negative ? '-' : '') + str;
    }
    const padded = str.padStart(decimals + 1, '0');
    const intPart = padded.slice(0, padded.length - decimals);
    const fracPart = padded.slice(padded.length - decimals);
    return (negative ? '-' : '') + intPart + '.' + fracPart;
  }

  /**
   * Exact Rational Formula Evaluator (PMD Section 3.5)
   */
  function evaluateFormula(expr, ctx) {
    if (typeof expr !== 'string' || expr.length === 0) return { error: 'Empty formula' };
    // Check 255 byte limit
    const byteLen = typeof TextEncoder === 'function' ? new TextEncoder().encode(expr).length : expr.length;
    if (byteLen > 255) return { error: 'Formula exceeds 255 bytes' };

    let pos = 0;
    const len = expr.length;
    let depth = 0;

    const skipWs = () => {
      while (pos < len && (expr[pos] === ' ' || expr[pos] === '\t')) pos++;
    };

    const parseFormula = () => {
      let left = parseTerm();
      if (left && left.error) return left;
      while (true) {
        skipWs();
        if (pos < len && (expr[pos] === '+' || expr[pos] === '-')) {
          const op = expr[pos++];
          const right = parseTerm();
          if (right && right.error) return right;
          if (!left || !right) {
            left = null;
          } else {
            const n = op === '+' ? left[0] * right[1] + right[0] * left[1] : left[0] * right[1] - right[0] * left[1];
            const d = left[1] * right[1];
            const normed = normFrac(n, d);
            if (normed && normed.overflow) return { error: 'Numeric overflow in formula' };
            left = normed;
          }
        } else {
          break;
        }
      }
      return left;
    };

    const parseTerm = () => {
      let left = parseFactor();
      if (left && left.error) return left;
      while (true) {
        skipWs();
        if (pos < len && (expr[pos] === '*' || expr[pos] === '/')) {
          const op = expr[pos++];
          const right = parseFactor();
          if (right && right.error) return right;
          if (!left || !right) {
            left = null;
          } else if (op === '*') {
            const normed = normFrac(left[0] * right[0], left[1] * right[1]);
            if (normed && normed.overflow) return { error: 'Numeric overflow in formula' };
            left = normed;
          } else {
            if (right[0] === 0n) {
              left = null; // divide by zero -> no value
            } else {
              const normed = normFrac(left[0] * right[1], left[1] * right[0]);
              if (normed && normed.overflow) return { error: 'Numeric overflow in formula' };
              left = normed;
            }
          }
        } else {
          break;
        }
      }
      return left;
    };

    const parseFactor = () => {
      skipWs();
      if (pos >= len) return { error: 'Unexpected end of formula' };

      if (expr[pos] === '-') {
        depth++;
        if (depth > 32) return { error: 'Formula nesting exceeds 32' };
        pos++;
        const inner = parseFactor();
        depth--;
        if (!inner || inner.error) return inner;
        return [-inner[0], inner[1]];
      }

      if (expr[pos] === '(') {
        depth++;
        if (depth > 32) return { error: 'Formula nesting exceeds 32' };
        pos++;
        const inner = parseFormula();
        depth--;
        if (inner && inner.error) return inner;
        skipWs();
        if (pos >= len || expr[pos] !== ')') return { error: 'Unmatched "(" in formula' };
        pos++;
        return inner;
      }

      if (/[0-9]/.test(expr[pos])) {
        const start = pos;
        while (pos < len && /[0-9]/.test(expr[pos])) pos++;
        let intDigits = expr.slice(start, pos);
        let fracDigits = '';
        if (pos < len && expr[pos] === '.') {
          pos++;
          const fStart = pos;
          while (pos < len && /[0-9]/.test(expr[pos])) pos++;
          fracDigits = expr.slice(fStart, pos);
          if (!fracDigits) return { error: 'Invalid trailing decimal point in formula' };
        }
        if (intDigits.length + fracDigits.length > 18) return { error: 'Number literal exceeds 18 digits' };
        const n = BigInt(intDigits + fracDigits);
        const d = pow10BigInt(fracDigits.length);
        const normed = normFrac(n, d);
        if (normed && normed.overflow) return { error: 'Numeric overflow in literal' };
        return normed;
      }

      if (/[a-z]/.test(expr[pos])) {
        const start = pos;
        while (pos < len && /[a-z0-9_]/.test(expr[pos])) pos++;
        const ident = expr.slice(start, pos);

        skipWs();
        if (pos < len && expr[pos] === '(') {
          pos++; // consume '('
          if (ident === 'sum' || ident === 'count' || ident === 'min' || ident === 'max') {
            skipWs();
            const argStart = pos;
            while (pos < len && /[a-z]/.test(expr[pos])) pos++;
            const arg = expr.slice(argStart, pos);
            skipWs();
            if (arg !== 'above' || pos >= len || expr[pos] !== ')') {
              return { error: `Function ${ident}() requires (above)` };
            }
            pos++;
            if (!ctx.aboveValues) return { error: 'above is only valid in a row formula' };
            const vals = ctx.aboveValues.filter(v => v !== null);
            if (ident === 'count') {
              return [BigInt(vals.length), 1n];
            }
            if (ident === 'sum') {
              let acc = [0n, 1n];
              for (const v of vals) {
                const next = normFrac(acc[0] * v[1] + v[0] * acc[1], acc[1] * v[1]);
                if (!next || next.overflow) return { error: 'Overflow in sum(above)' };
                acc = next;
              }
              return acc;
            }
            if (vals.length === 0) return null;
            let best = vals[0];
            for (let k = 1; k < vals.length; k++) {
              const cur = vals[k];
              const cmp = cur[0] * best[1] - best[0] * cur[1];
              if (ident === 'min' ? cmp < 0n : cmp > 0n) best = cur;
            }
            return best;
          } else if (ident === 'abs') {
            depth++;
            if (depth > 32) return { error: 'Formula nesting exceeds 32' };
            const inner = parseFormula();
            depth--;
            if (inner && inner.error) return inner;
            skipWs();
            if (pos >= len || expr[pos] !== ')') return { error: 'Missing ")" in abs()' };
            pos++;
            if (!inner) return null;
            return [inner[0] < 0n ? -inner[0] : inner[0], inner[1]];
          } else if (ident === 'round') {
            depth++;
            if (depth > 32) return { error: 'Formula nesting exceeds 32' };
            const inner = parseFormula();
            depth--;
            if (inner && inner.error) return inner;
            skipWs();
            if (pos >= len || expr[pos] !== ',') return { error: 'Missing "," in round(x, n)' };
            pos++;
            skipWs();
            if (pos >= len || !/[0-9]/.test(expr[pos])) return { error: 'Missing digit argument in round()' };
            const digitsCount = parseInt(expr[pos], 10);
            pos++;
            skipWs();
            if (pos >= len || expr[pos] !== ')') return { error: 'Missing ")" in round(x, n)' };
            pos++;
            if (!inner) return null;
            const scale = pow10BigInt(digitsCount);
            const absN = inner[0] < 0n ? -inner[0] : inner[0];
            const scaled = absN * scale;
            const q = scaled / inner[1];
            const r = scaled % inner[1];
            const roundedAbs = (r * 2n >= inner[1]) ? (q + 1n) : q;
            const roundedN = inner[0] < 0n ? -roundedAbs : roundedAbs;
            const res = normFrac(roundedN, scale);
            if (res && res.overflow) return { error: 'Overflow in round()' };
            return res;
          } else {
            return { error: `Unknown function ${ident}` };
          }
        }

        // Cell reference: name or name@name
        let colName = null;
        let rowName = null;
        if (pos < len && expr[pos] === '@') {
          pos++;
          const rStart = pos;
          while (pos < len && /[a-z0-9_]/.test(expr[pos])) pos++;
          rowName = expr.slice(rStart, pos);
          if (!IDENT_RE.test(rowName)) return { error: `Invalid row name after @ in ${ident}` };
          colName = ident;
        } else {
          if (ctx.isRowFormula) {
            rowName = ident;
            colName = ctx.currentColName;
          } else {
            colName = ident;
            rowName = ctx.currentRowName;
          }
        }
        return ctx.resolveCell(colName, rowName);
      }

      return { error: `Unexpected character "${expr[pos]}" in formula` };
    };

    const value = parseFormula();
    if (value && value.error) return value;
    skipWs();
    if (pos !== len) return { error: `Unexpected trailing tokens "${expr.slice(pos)}"` };
    return { value };
  }

  /**
   * Parse and resolve a `::: table` directive block lines (excluding outer ::: lines).
   */
  function parseTableDirectiveBlock(lines, directiveAttrs, startLineNum) {
    const res = {
      id: directiveAttrs.id || null,
      classes: directiveAttrs.classes || [],
      attrs: directiveAttrs.attrs || {},
      columns: [],
      rows: [],
      delimiterIdx: -1,
      alignments: [],
      caption: null,
      captionPosition: null,
      headerColumns: 0,
      errors: []
    };

    if (Object.prototype.hasOwnProperty.call(res.attrs, 'header-columns')) {
      const hc = res.attrs['header-columns'];
      if (!/^(0|[1-9][0-9]*)$/.test(hc)) {
        res.errors.push({ code: 'bad-table', message: `Invalid header-columns "${hc}"`, line: startLineNum });
      } else {
        res.headerColumns = parseInt(hc, 10);
      }
    }

    // Group lines into: columns phase, caption-before, table lines, caption-after
    let seenTable = false;
    let seenTableEnd = false;
    let seenNonCol = false;
    let captionLines = [];
    let tableRawLines = [];

    const flushCaption = (pos) => {
      if (captionLines.length > 0) {
        if (res.caption !== null) {
          res.errors.push({ code: 'bad-table', message: 'Multiple paragraphs/blocks inside table directive', line: startLineNum });
        } else {
          res.caption = captionLines.join('\n');
          res.captionPosition = pos;
        }
        captionLines = [];
      }
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const lineNo = startLineNum + idx + 1;
      const trimmed = line.trim();

      if (trimmed === '') {
        if (seenTable && !seenTableEnd) seenTableEnd = true;
        flushCaption(seenTable ? 'after' : 'before');
        continue;
      }

      if (trimmed.startsWith(':: ') || trimmed === '::') {
        if (seenNonCol || seenTable) {
          res.errors.push({ code: 'bad-table', message: ':: column must appear before caption and table', line: lineNo });
          continue;
        }
        const mCol = trimmed.match(/^::\s+([a-z][a-z0-9-]*)(?:\s+(.*))?$/);
        if (!mCol || mCol[1] !== 'column') {
          res.errors.push({ code: 'bad-table', message: 'Only :: column directives are allowed inside ::: table', line: lineNo });
          continue;
        }
        let colSpec = { name: null, type: 'text', decimals: 0, unit: null, is: null, classes: [] };
        if (mCol[2]) {
          const parsedAttr = parseAttributes(mCol[2]);
          if (!parsedAttr.valid || parsedAttr.id) {
            res.errors.push({ code: 'bad-column', message: 'Invalid :: column attributes (id not allowed)', line: lineNo });
            continue;
          }
          colSpec.classes = parsedAttr.classes;
          const allowedColKeys = new Set(['name', 'type', 'decimals', 'unit', 'is']);
          for (const k of Object.keys(parsedAttr.attrs)) {
            if (!allowedColKeys.has(k)) {
              res.errors.push({ code: 'bad-column', message: `Unknown column attribute "${k}"`, line: lineNo });
            }
          }
          if (parsedAttr.attrs.name !== undefined) {
            if (!IDENT_RE.test(parsedAttr.attrs.name) || res.columns.some(c => c.name === parsedAttr.attrs.name)) {
              res.errors.push({ code: 'bad-column', message: `Invalid or duplicate column name "${parsedAttr.attrs.name}"`, line: lineNo });
            } else {
              colSpec.name = parsedAttr.attrs.name;
            }
          }
          if (parsedAttr.attrs.type !== undefined) {
            if (!['text', 'number', 'date'].includes(parsedAttr.attrs.type)) {
              res.errors.push({ code: 'bad-column', message: `Invalid column type "${parsedAttr.attrs.type}"`, line: lineNo });
            } else {
              colSpec.type = parsedAttr.attrs.type;
            }
          }
          if (parsedAttr.attrs.decimals !== undefined) {
            if (colSpec.type !== 'number' || !/^[0-9]$/.test(parsedAttr.attrs.decimals)) {
              res.errors.push({ code: 'bad-column', message: `Invalid decimals "${parsedAttr.attrs.decimals}"`, line: lineNo });
            } else {
              colSpec.decimals = parseInt(parsedAttr.attrs.decimals, 10);
            }
          }
          if (parsedAttr.attrs.unit !== undefined) {
            if (colSpec.type !== 'number') {
              res.errors.push({ code: 'bad-column', message: 'unit is only valid on number columns', line: lineNo });
            }
            colSpec.unit = parsedAttr.attrs.unit;
          }
          if (parsedAttr.attrs.is !== undefined) {
            if (colSpec.type !== 'number') {
              res.errors.push({ code: 'bad-column', message: 'Column formula is only valid on number columns', line: lineNo });
            }
            colSpec.is = parsedAttr.attrs.is;
          }
        }
        res.columns.push(colSpec);
        continue;
      }

      if (trimmed.startsWith('|')) {
        if (seenTableEnd) {
          res.errors.push({ code: 'bad-table', message: 'Only one table allowed inside ::: table', line: lineNo });
          continue;
        }
        flushCaption('before');
        seenNonCol = true;
        seenTable = true;
        tableRawLines.push({ line, lineNo });
        continue;
      }

      // Otherwise caption text paragraph
      if (seenTable) seenTableEnd = true;
      seenNonCol = true;
      captionLines.push(line);
    }

    flushCaption(seenTable ? 'after' : 'before');

    if (tableRawLines.length < 2) {
      res.errors.push({ code: 'bad-table', message: 'Table directive missing pipe table', line: startLineNum });
      return res;
    }

    // Parse table rows
    for (let r = 0; r < tableRawLines.length; r++) {
      const { line, lineNo } = tableRawLines[r];
      const split = splitPipeRow(line);
      if (!split) {
        res.errors.push({ code: 'bad-table', message: 'Malformed pipe table row', line: lineNo });
        return res;
      }
      if (res.delimiterIdx === -1 && isDelimiterRow(split.cells)) {
        if (r === 0 || split.attrRaw) {
          res.errors.push({ code: 'bad-table', message: 'Table needs at least one header row and delimiter has no attributes', line: lineNo });
          return res;
        }
        res.delimiterIdx = r;
        res.alignments = getDelimiterAlignments(split.cells);
      } else {
        let rowAttr = { id: null, classes: [], attrs: {}, valid: true };
        if (split.attrRaw) {
          rowAttr = parseAttributes(split.attrRaw);
          if (!rowAttr.valid) {
            res.errors.push({ code: 'bad-attribute', message: 'Invalid row attribute block', line: lineNo });
          }
        }
        res.rows.push({
          cells: split.cells,
          attr: rowAttr,
          lineNo,
          isHeader: res.delimiterIdx === -1
        });
      }
    }

    if (res.delimiterIdx === -1) {
      res.errors.push({ code: 'bad-table', message: 'Table missing delimiter row', line: startLineNum });
      return res;
    }

    const numCols = res.alignments.length;
    if (res.headerColumns > numCols) {
      res.errors.push({ code: 'bad-table', message: 'header-columns exceeds column count', line: startLineNum });
    }
    if (res.columns.length > 0 && res.columns.length !== numCols) {
      res.errors.push({ code: 'bad-table', message: `Column count mismatch: ${res.columns.length} :: column vs ${numCols} table columns`, line: startLineNum });
    }

    // Validate uniform column counts + row attrs
    const seenRowNames = new Set();
    const colNames = new Set(res.columns.map(c => c.name).filter(Boolean));
    for (let r = 0; r < res.rows.length; r++) {
      const row = res.rows[r];
      if (row.cells.length !== numCols) {
        res.errors.push({ code: 'bad-table', message: `Row has ${row.cells.length} cells, expected ${numCols}`, line: row.lineNo });
        return res;
      }
      if (row.isHeader && (row.attr.attrs.name || row.attr.attrs.is)) {
        res.errors.push({ code: 'bad-table', message: 'Header row cannot have name or is attributes', line: row.lineNo });
      }
      if (row.attr.attrs.name !== undefined) {
        const rn = row.attr.attrs.name;
        if (!IDENT_RE.test(rn) || seenRowNames.has(rn) || colNames.has(rn)) {
          res.errors.push({ code: 'bad-table', message: `Invalid or duplicate row name "${rn}"`, line: row.lineNo });
        } else {
          seenRowNames.add(rn);
        }
      }
      if (row.attr.attrs.is !== undefined && res.columns.length === 0) {
        res.errors.push({ code: 'bad-formula', message: 'Row formula requires :: column definitions', line: row.lineNo });
      }
    }

    // Resolve joined cells (< and ^) in a table directive
    const numRows = res.rows.length;
    const headerRowCount = res.delimiterIdx;
    const owner = Array.from({ length: numRows }, () => Array(numCols).fill(null));
    const gridMeta = Array.from({ length: numRows }, () =>
      Array.from({ length: numCols }, () => ({ colspan: 1, rowspan: 1, hidden: false }))
    );

    for (let r = 0; r < numRows; r++) {
      for (let c = 0; c < numCols; c++) {
        const rawCell = res.rows[r].cells[c];
        if (rawCell === '<') {
          if (c === 0) {
            res.errors.push({ code: 'bad-table', message: 'Joined cell "<" cannot be in first column', line: res.rows[r].lineNo });
            continue;
          }
          const leftOwner = owner[r][c - 1];
          if (!leftOwner) {
            res.errors.push({ code: 'bad-table', message: 'Invalid "<" cell join', line: res.rows[r].lineNo });
            continue;
          }
          owner[r][c] = leftOwner;
          gridMeta[r][c].hidden = true;
        } else if (rawCell === '^') {
          if (r === 0 || r === headerRowCount) {
            res.errors.push({ code: 'bad-table', message: 'Joined cell "^" cannot cross header/body boundary or top row', line: res.rows[r].lineNo });
            continue;
          }
          const topOwner = owner[r - 1][c];
          if (!topOwner) {
            res.errors.push({ code: 'bad-table', message: 'Invalid "^" cell join', line: res.rows[r].lineNo });
            continue;
          }
          owner[r][c] = topOwner;
          gridMeta[r][c].hidden = true;
        } else {
          owner[r][c] = { r, c };
        }
      }
    }

    // Verify every joined region is a strict rectangle anchored at (r0, c0)
    const bounds = new Map();
    for (let r = 0; r < numRows; r++) {
      for (let c = 0; c < numCols; c++) {
        const own = owner[r][c];
        if (!own) continue;
        const key = `${own.r}:${own.c}`;
        if (!bounds.has(key)) {
          bounds.set(key, { r0: own.r, c0: own.c, r1: r, c1: c, count: 0 });
        }
        const b = bounds.get(key);
        b.r1 = Math.max(b.r1, r);
        b.c1 = Math.max(b.c1, c);
        b.count++;
      }
    }
    for (const b of bounds.values()) {
      const expectedArea = (b.r1 - b.r0 + 1) * (b.c1 - b.c0 + 1);
      if (b.count !== expectedArea) {
        res.errors.push({ code: 'bad-table', message: 'Joined table cells must form a rectangle', line: res.rows[b.r0].lineNo });
      }
      if (b.r0 < headerRowCount && b.r1 >= headerRowCount) {
        res.errors.push({ code: 'bad-table', message: 'Joined cell cannot span across header and body rows', line: res.rows[b.r0].lineNo });
      }
      gridMeta[b.r0][b.c0].colspan = b.c1 - b.c0 + 1;
      gridMeta[b.r0][b.c0].rowspan = b.r1 - b.r0 + 1;
    }

    res.gridMeta = gridMeta;
    res.owner = owner;
    return res;
  }

  /**
   * Flatten PMD inline syntax to plain comparable text for comment quote matching (Section 2.4).
   */
  function flattenInlineTextForQuote(rawText) {
    let s = String(rawText || '');
    // Replace images, fields, checks, choices, page refs with U+FFFC
    s = s.replace(/!\[(?:\\.|[^\]])*\]\((?:\\.|[^)])*\)/g, '\uFFFC');
    s = s.replace(/(?<![a-zA-Z0-9:]):(?:field|check|choice|page)\{[^}]*\}/g, '\uFFFC');
    // Unwrap other inline directives :name[content]{attrs}
    s = s.replace(/(?<![a-zA-Z0-9:]):[a-z][a-z0-9-]*(?:\[([^\]]*)\])?(?:\{[^}]*\})?/g, (_, inner) => inner || '');
    // Unwrap links [text](url)
    s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    // Unwrap emphasis & strong markers (keep code span content)
    s = s.replace(/`([^`]*)`/g, '$1');
    s = s.replace(/\*\*/g, '').replace(/\*/g, '');
    // Escapes at end of lines -> U+000A placeholder
    s = s.replace(/\\\n/g, '\uE000');
    // Unescape ASCII punctuation
    s = s.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1');
    // Collapse whitespace runs
    s = s.replace(/[ \t\n]+/g, ' ').trim();
    s = s.replace(/\uE000/g, '\n');
    return s;
  }

  class PmdEngine {
    static isPmd(text) {
      return typeof text === 'string' && PMD_HEADER_RE.test(text);
    }

    static parseAttributes(raw) {
      return parseAttributes(raw);
    }

    /**
     * Parse raw .pmd string into structured representation.
     */
    static parse(rawText) {
      const text = typeof rawText === 'string' ? rawText : '';
      const hasBom = text.charCodeAt(0) === 0xFEFF;
      const hasCr = text.includes('\r');
      const normalized = (hasBom ? text.slice(1) : text).replace(/\r\n?/g, '\n');

      const doc = {
        isPmd: true,
        version: '0.1',
        rawHeader: '%PMD-0.1',
        hasBom,
        hasCr,
        parseErrors: [],
        metaEntries: [],
        meta: {
          title: '',
          authors: [],
          date: '',
          lang: '',
          subject: '',
          keywords: [],
          extra: []
        },
        body: '',
        bodyRaw: '',
        style: '',
        assets: new Map(),
        assetList: [],
        layout: '',
        layoutValid: false,
        formEntries: [],
        form: new Map(),
        commentsText: '',
        comments: [],
        signatureHeader: '',
        signature: ''
      };

      const lines = normalized.split('\n');
      // Check trailing newline
      const endsWithNewline = normalized.endsWith('\n');
      if (lines.length > 0 && lines[lines.length - 1] === '') {
        lines.pop();
      }

      if (lines.length === 0) {
        doc.parseErrors.push({ code: 'unsupported-version', message: 'Empty PMD file', line: 1 });
        return doc;
      }

      const headerMatch = lines[0].match(/^%PMD-(\d+)\.(\d+)$/);
      if (!headerMatch) {
        doc.parseErrors.push({ code: 'unsupported-version', message: `Invalid header "${lines[0]}"`, line: 1 });
      } else {
        doc.version = `${headerMatch[1]}.${headerMatch[2]}`;
        doc.rawHeader = lines[0];
        if (doc.version !== '0.1') {
          doc.parseErrors.push({ code: 'unsupported-version', message: `Unsupported PMD version ${doc.version}`, line: 1 });
        }
      }

      // Scan sections
      const sections = [];
      let currentSection = null;
      let orderIdx = -1;
      let seenMeta = false;
      let seenBody = false;
      let seenEnd = false;
      const seenSingles = new Set();

      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        const lineNum = i + 1;
        if (line.startsWith('%PMD:')) {
          const m = line.match(SECTION_MARKER_RE);
          if (!m) {
            doc.parseErrors.push({ code: 'section-order', message: `Malformed section marker "${line}"`, line: lineNum });
            continue;
          }
          const name = m[1];
          const args = m[2] ? m[2].trim() : '';
          const idx = SECTION_ORDER.indexOf(name);
          if (idx === -1) {
            doc.parseErrors.push({ code: 'section-order', message: `Unknown section "%PMD:${name}"`, line: lineNum });
            continue;
          }
          if (idx < orderIdx || (name !== 'asset' && seenSingles.has(name))) {
            doc.parseErrors.push({ code: 'section-order', message: `Section "%PMD:${name}" is out of order or repeated`, line: lineNum });
          }
          orderIdx = idx;
          if (name !== 'asset') seenSingles.add(name);
          if (name === 'meta') seenMeta = true;
          if (name === 'body') {
            if (!seenMeta) {
              doc.parseErrors.push({ code: 'section-order', message: 'The meta section must precede body', line: lineNum });
            }
            seenBody = true;
          }
          if (name === 'end') {
            seenEnd = true;
            if (args) {
              doc.parseErrors.push({ code: 'section-order', message: '%PMD:end takes no arguments', line: lineNum });
            }
            if (i !== lines.length - 1 || !endsWithNewline) {
              doc.parseErrors.push({ code: 'missing-end', message: 'Content or missing trailing newline after %PMD:end', line: lineNum });
            }
          }
          currentSection = { name, args, lineNum, lines: [] };
          sections.push(currentSection);
        } else {
          if (currentSection) {
            if (currentSection.name === 'end') {
              doc.parseErrors.push({ code: 'missing-end', message: 'Lines found after %PMD:end', line: lineNum });
            } else {
              currentSection.lines.push(line);
            }
          } else {
            doc.parseErrors.push({ code: 'section-order', message: 'Content found before first %PMD: section', line: lineNum });
          }
        }
      }

      if (!seenMeta || !seenBody) {
        doc.parseErrors.push({ code: 'section-order', message: 'Missing required %PMD:meta or %PMD:body section', line: 1 });
      }
      if (!seenEnd) {
        doc.parseErrors.push({ code: 'missing-end', message: 'Missing required %PMD:end marker', line: lines.length });
      }

      for (const sec of sections) {
        const joined = sec.lines.join('\n');
        if (sec.name === 'meta') {
          this._parseMetaSection(sec.lines, sec.lineNum, doc);
        } else if (sec.name === 'body') {
          doc.bodyRaw = joined;
          doc.body = unescapePmdBodyLines(joined);
        } else if (sec.name === 'style') {
          doc.style = joined;
        } else if (sec.name === 'asset') {
          this._parseAssetSection(sec.args, sec.lines, sec.lineNum, doc);
        } else if (sec.name === 'layout') {
          doc.layout = joined;
          doc.layoutValid = Boolean(joined.trim());
        } else if (sec.name === 'form') {
          this._parseFormSection(sec.lines, sec.lineNum, doc);
        } else if (sec.name === 'comments') {
          doc.commentsText = unescapePmdBodyLines(joined);
          this._parseCommentsSection(doc.commentsText, sec.lineNum, doc);
        } else if (sec.name === 'signature') {
          doc.signatureHeader = sec.args;
          doc.signature = joined;
        }
      }

      return doc;
    }

    static _parseMetaSection(lines, startLine, doc) {
      const seenSingletons = new Set();
      lines.forEach((line, idx) => {
        const lineNo = startLine + idx + 1;
        if (line === '') return; // tolerate blank separator? Flag if invalid key: value
        const colonIdx = line.indexOf(':');
        if (colonIdx === -1) {
          doc.parseErrors.push({ code: 'bad-meta', message: `Invalid meta entry "${line}"`, line: lineNo });
          return;
        }
        const key = line.slice(0, colonIdx);
        const value = line.slice(colonIdx + 1).trim();
        if (!KEY_RE.test(key) || !value) {
          doc.parseErrors.push({ code: 'bad-meta', message: `Invalid meta key/value "${line}"`, line: lineNo });
          return;
        }
        if (SINGLETON_META_KEYS.has(key)) {
          if (seenSingletons.has(key)) {
            doc.parseErrors.push({ code: 'bad-meta', message: `Duplicate meta key "${key}"`, line: lineNo });
          }
          seenSingletons.add(key);
        }
        if (key === 'date' && !isValidPmdDate(value)) {
          doc.parseErrors.push({ code: 'bad-meta', message: `Invalid date "${value}"`, line: lineNo });
        }
        if (key === 'lang' && !isValidLangTag(value)) {
          doc.parseErrors.push({ code: 'bad-meta', message: `Invalid lang tag "${value}"`, line: lineNo });
        }

        doc.metaEntries.push({ key, value, lineNo });
        if (key === 'title') doc.meta.title = value;
        else if (key === 'author') doc.meta.authors.push(value);
        else if (key === 'date') doc.meta.date = value;
        else if (key === 'lang') doc.meta.lang = value;
        else if (key === 'subject') doc.meta.subject = value;
        else if (key === 'keyword') doc.meta.keywords.push(value);
        else doc.meta.extra.push({ key, value });
      });
    }

    static _parseAssetSection(args, lines, startLine, doc) {
      const parts = (args || '').split(/\s+/).filter(Boolean);
      if (parts.length !== 3) {
        doc.parseErrors.push({ code: 'section-order', message: `Invalid %PMD:asset header "${args}"`, line: startLine });
        return;
      }
      const [id, mediaType, encoding] = parts;
      if (!ASSET_ID_RE.test(id)) {
        doc.parseErrors.push({ code: 'unknown-asset', message: `Invalid asset id "${id}"`, line: startLine });
      }
      if (doc.assets.has(id)) {
        doc.parseErrors.push({ code: 'duplicate-id', message: `Duplicate asset id "${id}"`, line: startLine });
      }
      if (encoding !== 'utf8' && encoding !== 'base64') {
        doc.parseErrors.push({ code: 'bad-base64', message: `Unknown asset encoding "${encoding}"`, line: startLine });
      }
      const rawContent = lines.join('\n');
      if (encoding === 'base64' && !isValidBase64(rawContent)) {
        doc.parseErrors.push({ code: 'bad-base64', message: `Invalid base64 data in asset "${id}"`, line: startLine });
      }
      const assetObj = { id, mediaType, encoding, rawContent, lineNo: startLine };
      doc.assets.set(id, assetObj);
      doc.assetList.push(assetObj);
    }

    static _parseFormSection(lines, startLine, doc) {
      const seen = new Set();
      lines.forEach((line, idx) => {
        const lineNo = startLine + idx + 1;
        if (!line) return;
        const colonIdx = line.indexOf(':');
        if (colonIdx === -1) {
          doc.parseErrors.push({ code: 'bad-form', message: `Invalid form entry "${line}"`, line: lineNo });
          return;
        }
        const name = line.slice(0, colonIdx);
        const value = line.slice(colonIdx + 1).trim();
        if (!KEY_RE.test(name) || !value || seen.has(name)) {
          doc.parseErrors.push({ code: 'bad-form', message: `Invalid or duplicate form key "${name}"`, line: lineNo });
          return;
        }
        seen.add(name);
        doc.formEntries.push({ name, value, lineNo });
        doc.form.set(name, value);
      });
    }

    static _parseCommentsSection(text, startLine, doc) {
      if (!text.trim()) return;
      const lines = text.split('\n');
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) {
          i++;
          continue;
        }
        const mOpen = trimmed.match(/^(:{3,})\s+([a-z][a-z0-9-]*)(?:\s+(.*))?$/);
        if (mOpen) {
          const fenceLen = mOpen[1].length;
          const name = mOpen[2];
          if (name !== 'comment') {
            doc.parseErrors.push({ code: 'bad-comment', message: `Only comment directives allowed in %PMD:comments`, line: startLine + i + 1 });
          }
          const attr = mOpen[3] ? parseAttributes(mOpen[3]) : { id: null, classes: [], attrs: {}, valid: true };
          if (!attr.valid) {
            doc.parseErrors.push({ code: 'bad-comment', message: 'Invalid attributes in comment directive', line: startLine + i + 1 });
          }
          const bodyLines = [];
          i++;
          let closed = false;
          while (i < lines.length) {
            const closeRe = new RegExp(`^:{${fenceLen},}\\s*$`);
            if (closeRe.test(lines[i].trim())) {
              closed = true;
              i++;
              break;
            }
            bodyLines.push(lines[i]);
            i++;
          }
          if (!closed) {
            doc.parseErrors.push({ code: 'bad-comment', message: 'Unclosed ::: comment directive', line: startLine + i });
          }
          doc.comments.push({
            id: attr.id,
            classes: attr.classes,
            attrs: attr.attrs,
            by: attr.attrs.by || null,
            date: attr.attrs.date || null,
            at: attr.attrs.at || null,
            quote: attr.attrs.quote || null,
            re: attr.attrs.re || null,
            body: bodyLines.join('\n'),
            isLeaf: false,
            lineNo: startLine + i
          });
          continue;
        }

        const mLeaf = trimmed.match(/^::\s+([a-z][a-z0-9-]*)(?:\s+(.*))?$/);
        if (mLeaf && mLeaf[1] === 'comment') {
          const attr = mLeaf[2] ? parseAttributes(mLeaf[2]) : { id: null, classes: [], attrs: {}, valid: true };
          if (!attr.valid) {
            doc.parseErrors.push({ code: 'bad-comment', message: 'Invalid attributes in leaf comment', line: startLine + i + 1 });
          }
          doc.comments.push({
            id: attr.id,
            classes: attr.classes,
            attrs: attr.attrs,
            by: attr.attrs.by || null,
            date: attr.attrs.date || null,
            at: attr.attrs.at || null,
            quote: attr.attrs.quote || null,
            re: attr.attrs.re || null,
            body: '',
            isLeaf: true,
            lineNo: startLine + i + 1
          });
          i++;
          continue;
        }

        doc.parseErrors.push({ code: 'bad-comment', message: `Unexpected content in %PMD:comments: "${trimmed}"`, line: startLine + i + 1 });
        i++;
      }
    }

    /**
     * Run full PMD 0.1 validity checks (Section 4 + Section 10.3 layout form check).
     */
    static validate(parsed) {
      const errors = [...(parsed.parseErrors || [])];
      const warnings = [];
      const addErr = (code, message, line = 1) => errors.push({ code, message, line });

      const ids = new Map(); // id -> line
      const registerId = (id, line, fromComment = false) => {
        if (!id) return;
        if (ids.has(id)) {
          addErr('duplicate-id', `Duplicate id "#${id}"`, line);
        } else {
          ids.set(id, { line, fromComment });
        }
      };

      const checkLangAttr = (attrs, line) => {
        if (attrs && Object.prototype.hasOwnProperty.call(attrs, 'lang')) {
          if (!isValidLangTag(attrs.lang)) {
            addErr('bad-attribute', `Invalid lang tag "${attrs.lang}"`, line);
          }
        }
      };

      const fields = new Map(); // name -> { type: 'field'|'check'|'choice', values: Set }
      const internalLinks = []; // { id, line }
      const pageRefs = []; // { of, line }
      const externalImages = [];
      const blockByLine = new Map(); // 1-based body line -> { type, text }

      // Track structural body lines
      const bodyLines = (parsed.body || '').split('\n');
      let inCodeFence = false;
      let fenceLen = 0;
      const directiveStack = [];
      const listIndentStack = []; // expected continuation indent widths
      let activeParaLines = [];
      let activeParaStart = 0;

      const scanInlineTokens = (text, lineNo, inComment = false) => {
        if (!text) return;
        // Strip inline code spans carefully first while validating inline syntax outside them
        let i = 0;
        const len = text.length;
        while (i < len) {
          // Code span
          if (text[i] === '`') {
            let tickCount = 0;
            while (i + tickCount < len && text[i + tickCount] === '`') tickCount++;
            let j = i + tickCount;
            let matched = false;
            while (j < len) {
              if (text[j] === '`') {
                let closeCount = 0;
                while (j + closeCount < len && text[j + closeCount] === '`') closeCount++;
                if (closeCount === tickCount) {
                  i = j + closeCount;
                  matched = true;
                  break;
                }
                j += closeCount;
              } else {
                j++;
              }
            }
            if (!matched) i += tickCount;
            continue;
          }

          // Escaped char
          if (text[i] === '\\' && i + 1 < len) {
            i += 2;
            continue;
          }

          // Image ![alt](target)
          if (text[i] === '!' && text[i + 1] === '[') {
            const closeBracket = text.indexOf(']', i + 2);
            if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
              const closeParen = this._findTargetEnd(text, closeBracket + 2);
              if (closeParen !== -1) {
                const target = text.slice(closeBracket + 2, closeParen).trim();
                if (!target.startsWith('asset:')) {
                  addErr('external-image', `Image target "${target}" must use asset:<id>`, lineNo);
                } else {
                  const assetId = target.slice(6);
                  if (!parsed.assets.has(assetId)) {
                    addErr('unknown-asset', `Unknown asset "${assetId}"`, lineNo);
                  }
                }
                i = closeParen + 1;
                continue;
              }
            }
          }

          // Link [text](target)
          if (text[i] === '[') {
            const closeBracket = text.indexOf(']', i + 1);
            if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
              const closeParen = this._findTargetEnd(text, closeBracket + 2);
              if (closeParen !== -1) {
                const target = text.slice(closeBracket + 2, closeParen).trim();
                if (target.startsWith('#')) {
                  internalLinks.push({ id: target.slice(1), line: lineNo });
                } else if (!URL_SCHEME_RE.test(target)) {
                  addErr('relative-link', `Relative link "${target}" has no URL scheme`, lineNo);
                }
                i = closeParen + 1;
                continue;
              }
            }
          }

          // Inline directive :name[content]{attrs}
          if (text[i] === ':' && (i === 0 || !/[A-Za-z0-9:]/.test(text[i - 1]))) {
            const afterColon = text.slice(i + 1);
            const mName = afterColon.match(/^([a-z][a-z0-9-]*)(\[|\{)/);
            if (mName) {
              const dirName = mName[1];
              let cur = i + 1 + dirName.length;
              let hasContent = false;
              let contentStr = '';
              if (text[cur] === '[') {
                const endBr = this._findBalancedBracket(text, cur);
                if (endBr !== -1) {
                  hasContent = true;
                  contentStr = text.slice(cur + 1, endBr);
                  cur = endBr + 1;
                }
              }
              let attrSpec = { id: null, classes: [], attrs: {}, valid: true };
              if (text[cur] === '{') {
                const endBrace = findAttrBlockEnd(text, cur);
                if (endBrace !== -1) {
                  attrSpec = parseAttributes(text.slice(cur, endBrace + 1));
                  if (!attrSpec.valid) {
                    addErr('bad-attribute', `Invalid attribute block on inline directive :${dirName}`, lineNo);
                  }
                  cur = endBrace + 1;
                } else {
                  attrSpec.valid = false;
                }
              }

              if (hasContent || text[i + 1 + dirName.length] === '{') {
                registerId(attrSpec.id, lineNo, inComment);
                checkLangAttr(attrSpec.attrs, lineNo);

                if (dirName === 'page') {
                  if (hasContent || !attrSpec.attrs.of) {
                    addErr('bad-directive', ':page directive must have of=<id> and no content', lineNo);
                  } else {
                    pageRefs.push({ of: attrSpec.attrs.of, line: lineNo });
                  }
                  if (inComment) addErr('bad-comment', 'Comments cannot contain :page directives', lineNo);
                } else if (dirName === 'field' || dirName === 'check' || dirName === 'choice') {
                  if (inComment) addErr('bad-comment', 'Comments cannot contain form fields', lineNo);
                  const fName = attrSpec.attrs.name;
                  if (hasContent || !fName || !KEY_RE.test(fName)) {
                    addErr('bad-field', `:${dirName} requires a valid name and no content`, lineNo);
                  } else if (dirName === 'choice') {
                    const val = attrSpec.attrs.value;
                    if (!val) {
                      addErr('bad-field', ':choice requires a value attribute', lineNo);
                    } else if (fields.has(fName)) {
                      const existing = fields.get(fName);
                      if (existing.type !== 'choice' || existing.values.has(val)) {
                        addErr('bad-field', `Duplicate or mismatched choice "${fName}=${val}"`, lineNo);
                      } else {
                        existing.values.add(val);
                      }
                    } else {
                      fields.set(fName, { type: 'choice', values: new Set([val]) });
                    }
                  } else {
                    if (fields.has(fName)) {
                      addErr('bad-field', `Duplicate field name "${fName}"`, lineNo);
                    } else {
                      fields.set(fName, { type: dirName, values: new Set() });
                    }
                  }
                }

                if (hasContent) scanInlineTokens(contentStr, lineNo, inComment);
                i = cur;
                continue;
              }
            }
          }

          i++;
        }
      };

      const flushParagraph = () => {
        if (activeParaLines.length > 0) {
          blockByLine.set(activeParaStart, {
            type: 'paragraph',
            text: flattenInlineTextForQuote(activeParaLines.join('\n'))
          });
          activeParaLines = [];
        }
      };

      for (let idx = 0; idx < bodyLines.length; idx++) {
        const line = bodyLines[idx];
        const lineNo = idx + 1;

        if (inCodeFence) {
          const closeMatch = line.match(/^ {0}(`{3,})\s*$/);
          if (closeMatch && closeMatch[1].length >= fenceLen) {
            inCodeFence = false;
            fenceLen = 0;
          }
          continue;
        }

        // Check indentation inside or outside list contexts
        const leadingSpaces = line.match(/^ +/);
        const mBul = line.match(/^( *)- /);
        const mOrd = line.match(/^( *)(\d{1,9})\. /);
        const isNestedListLine = Boolean((mBul && mBul[1].length > 0) || (mOrd && mOrd[1].length > 0));
        if (leadingSpaces && line.trim() !== '') {
          const indentCount = leadingSpaces[0].length;
          if (isNestedListLine) {
            let acc = 0;
            let matchedPrefix = false;
            for (let k = 0; k < listIndentStack.length; k++) {
              acc += listIndentStack[k];
              if (acc === indentCount) {
                matchedPrefix = true;
                break;
              }
            }
            if (!matchedPrefix) {
              addErr('bad-indent', `Unexpected indentation (${indentCount} spaces)`, lineNo);
            }
          } else {
            const expectedIndent = listIndentStack.reduce((sum, w) => sum + w, 0);
            if (indentCount !== expectedIndent) {
              addErr('bad-indent', `Unexpected indentation (${indentCount} spaces)`, lineNo);
            }
          }
        }

        const effective = line.trimStart();

        if (line.trim() === '') {
          flushParagraph();
          continue;
        }

        // Reset list indent stack if non-indented non-list line starts at col 0
        if (!leadingSpaces && !/^(?:- |\d{1,9}\. )/.test(line)) {
          listIndentStack.length = 0;
        }

        // Code fence opening
        const mFence = effective.match(/^(`{3,})(.*)$/);
        if (mFence) {
          flushParagraph();
          blockByLine.set(lineNo, { type: 'code', text: '' });
          inCodeFence = true;
          fenceLen = mFence[1].length;
          continue;
        }

        // Bad list markers * or +
        if (/^(?:>\s*)*(?:\*|\+)\s/.test(effective)) {
          addErr('bad-list-marker', 'Use "-" for bulleted lists instead of "*" or "+"', lineNo);
        }

        // Track list item indentation
        if (mBul) {
          flushParagraph();
          if (mBul[1].length === 0) {
            listIndentStack.length = 0;
            listIndentStack.push(2);
          } else {
            let acc = 0;
            let k = 0;
            while (k < listIndentStack.length) {
              acc += listIndentStack[k++];
              if (acc >= mBul[1].length) break;
            }
            listIndentStack.length = k;
            listIndentStack.push(2);
          }
          const content = line.slice(mBul[0].length);
          blockByLine.set(lineNo, { type: 'paragraph', text: flattenInlineTextForQuote(content) });
          scanInlineTokens(content, lineNo);
          continue;
        }
        if (mOrd) {
          flushParagraph();
          const markerWidth = mOrd[2].length + 2;
          if (mOrd[1].length === 0) {
            listIndentStack.length = 0;
            listIndentStack.push(markerWidth);
          } else {
            let acc = 0;
            let k = 0;
            while (k < listIndentStack.length) {
              acc += listIndentStack[k++];
              if (acc >= mOrd[1].length) break;
            }
            listIndentStack.length = k;
            listIndentStack.push(markerWidth);
          }
          const content = line.slice(mOrd[0].length);
          blockByLine.set(lineNo, { type: 'paragraph', text: flattenInlineTextForQuote(content) });
          scanInlineTokens(content, lineNo);
          continue;
        }

        // Directive container :::
        const mDirOpen = effective.match(/^(:{3,})\s+([a-z][a-z0-9-]*)(?:\s+(.*))?$/);
        if (mDirOpen) {
          flushParagraph();
          blockByLine.set(lineNo, { type: 'directive', text: '' });
          const dLen = mDirOpen[1].length;
          const dName = mDirOpen[2];
          const attrRaw = mDirOpen[3] ? mDirOpen[3].trim() : '';
          let attrSpec = { id: null, classes: [], attrs: {}, valid: true };
          if (attrRaw) {
            attrSpec = parseAttributes(attrRaw);
            if (!attrSpec.valid) {
              addErr('bad-attribute', `Invalid attribute block on ::: ${dName}`, lineNo);
            }
          }
          registerId(attrSpec.id, lineNo);
          checkLangAttr(attrSpec.attrs, lineNo);

          if (dName === 'table') {
            // Collect until matching closing colons
            const tableLines = [];
            let closed = false;
            const startTblLine = lineNo;
            while (idx + 1 < bodyLines.length) {
              idx++;
              const tLine = bodyLines[idx];
              const closeRe = new RegExp(`^:{${dLen},}\\s*$`);
              if (closeRe.test(tLine.trim())) {
                closed = true;
                break;
              }
              tableLines.push(tLine);
            }
            if (!closed) {
              addErr('bad-table', 'Unclosed ::: table directive', startTblLine);
            } else {
              const tbl = parseTableDirectiveBlock(tableLines, attrSpec, startTblLine);
              tbl.errors.forEach(e => addErr(e.code, e.message, e.line));
              this._validateTableFormulasAndTypes(tbl, addErr, registerId, scanInlineTokens, blockByLine);
            }
            continue;
          }

          if (directiveStack.length >= 32) {
            addErr('too-deep', 'Directive nesting exceeds 32', lineNo);
          }
          directiveStack.push({ len: dLen, name: dName, lineNo });
          continue;
        }

        const mDirClose = effective.match(/^(:{3,})\s*$/);
        if (mDirClose && directiveStack.length > 0) {
          flushParagraph();
          directiveStack.pop();
          continue;
        }

        // Leaf directive ::
        const mLeaf = effective.match(/^::\s+([a-z][a-z0-9-]*)(?:\s+(.*))?$/);
        if (mLeaf) {
          flushParagraph();
          const dName = mLeaf[1];
          const attrRaw = mLeaf[2] ? mLeaf[2].trim() : '';
          let attrSpec = { id: null, classes: [], attrs: {}, valid: true };
          if (attrRaw) {
            attrSpec = parseAttributes(attrRaw);
            if (!attrSpec.valid) {
              addErr('bad-attribute', `Invalid attribute block on :: ${dName}`, lineNo);
            }
          }
          registerId(attrSpec.id, lineNo);
          checkLangAttr(attrSpec.attrs, lineNo);
          if (dName === 'column') {
            addErr('bad-directive', ':: column is only allowed inside ::: table', lineNo);
          }
          continue;
        }

        // Heading
        const mHead = effective.match(/^(#{1,6}) (.*)$/);
        if (mHead) {
          flushParagraph();
          let headingText = mHead[2];
          const braceIdx = headingText.search(/(?:^|\s)\{/);
          if (braceIdx !== -1) {
            const actualBrace = headingText[braceIdx] === '{' ? braceIdx : braceIdx + 1;
            const potentialAttr = headingText.slice(actualBrace).trim();
            const parsedAttr = parseAttributes(potentialAttr);
            if (parsedAttr.valid) {
              registerId(parsedAttr.id, lineNo);
              checkLangAttr(parsedAttr.attrs, lineNo);
              headingText = headingText.slice(0, actualBrace).trim();
            }
          }
          blockByLine.set(lineNo, { type: 'heading', text: flattenInlineTextForQuote(headingText) });
          scanInlineTokens(headingText, lineNo);
          continue;
        }

        // Standalone pipe table outside ::: table
        if (effective.startsWith('|')) {
          flushParagraph();
          const standaloneRows = [{ line: effective, lineNo }];
          while (idx + 1 < bodyLines.length && bodyLines[idx + 1].trimStart().startsWith('|')) {
            idx++;
            standaloneRows.push({ line: bodyLines[idx].trimStart(), lineNo: idx + 1 });
          }
          const tableStart = standaloneRows[0].lineNo;
          let delimCount = -1;
          let cellTexts = [];
          let foundDelim = false;
          for (let r = 0; r < standaloneRows.length; r++) {
            const sp = splitPipeRow(standaloneRows[r].line);
            if (!sp) {
              addErr('bad-table', 'Malformed pipe table row', standaloneRows[r].lineNo);
              break;
            }
            if (!foundDelim && isDelimiterRow(sp.cells)) {
              if (r === 0) {
                addErr('bad-table', 'Table needs a header row before delimiter row', standaloneRows[r].lineNo);
                break;
              }
              foundDelim = true;
              delimCount = sp.cells.length;
            } else {
              if (foundDelim && sp.cells.length !== delimCount) {
                addErr('bad-table', `Table row cell count (${sp.cells.length}) does not match delimiter (${delimCount})`, standaloneRows[r].lineNo);
              } else if (!foundDelim) {
                // Header rows must also match once delimiter is found
                standaloneRows[r]._cells = sp.cells;
              }
              sp.cells.forEach(c => {
                scanInlineTokens(c, standaloneRows[r].lineNo);
                cellTexts.push(flattenInlineTextForQuote(c));
              });
            }
          }
          if (!foundDelim) {
            addErr('bad-table', 'Pipe table missing delimiter row', tableStart);
          } else {
            for (const sr of standaloneRows) {
              if (sr._cells && sr._cells.length !== delimCount) {
                addErr('bad-table', `Header row cell count (${sr._cells.length}) does not match delimiter (${delimCount})`, sr.lineNo);
              }
            }
          }
          blockByLine.set(tableStart, { type: 'table', text: cellTexts.join('\u0000') });
          continue;
        }

        // Blockquote >
        if (effective.startsWith('>')) {
          flushParagraph();
          const quoteContent = effective.replace(/^>\s?/, '');
          scanInlineTokens(quoteContent, lineNo);
          continue;
        }

        // Rule ---
        if (effective === '---') {
          flushParagraph();
          continue;
        }

        // Paragraph line
        if (activeParaLines.length === 0) activeParaStart = lineNo;
        const pLine = leadingSpaces && expectedIndentMatch(listIndentStack, leadingSpaces[0].length)
          ? line.slice(leadingSpaces[0].length)
          : effective;
        activeParaLines.push(pLine);
        scanInlineTokens(pLine, lineNo);
      }

      flushParagraph();

      if (inCodeFence) {
        addErr('unclosed-fence', 'Code fence was opened without matching closing backticks', bodyLines.length);
      }
      if (directiveStack.length > 0) {
        addErr('bad-directive', `Unclosed ::: ${directiveStack[directiveStack.length - 1].name} directive`, directiveStack[directiveStack.length - 1].lineNo);
      }

      // Check internal links & page references against body ids
      for (const link of internalLinks) {
        if (!ids.has(link.id) || ids.get(link.id).fromComment) {
          addErr('unknown-id', `Link target "#${link.id}" does not match any id in body`, link.line);
        }
      }
      for (const pr of pageRefs) {
        if (!ids.has(pr.of) || ids.get(pr.of).fromComment) {
          addErr('unknown-id', `:page{of=${pr.of}} targets unknown id`, pr.line);
        }
      }

      // Check Form against Fields (Section 4)
      for (const [fName, fVal] of parsed.form.entries()) {
        if (!fields.has(fName)) {
          addErr('bad-form', `Form entry "${fName}" has no matching field in body`, 1);
          continue;
        }
        const fieldDef = fields.get(fName);
        if (fieldDef.type === 'check' && fVal !== 'yes' && fVal !== 'no') {
          addErr('bad-form', `Check field "${fName}" must be "yes" or "no" (got "${fVal}")`, 1);
        } else if (fieldDef.type === 'choice' && !fieldDef.values.has(fVal)) {
          addErr('bad-form', `Choice field "${fName}" has invalid value "${fVal}"`, 1);
        }
      }

      // Check Comments (Section 2.4 & 4)
      const commentIds = new Set();
      parsed.comments.forEach(c => {
        if (c.id) {
          registerId(c.id, c.lineNo, true);
          commentIds.add(c.id);
        }
      });
      parsed.comments.forEach(c => {
        if (!c.by) addErr('bad-comment', 'Comment is missing required "by" attribute', c.lineNo);
        if (c.date && !isValidPmdDate(c.date)) addErr('bad-comment', `Invalid comment date "${c.date}"`, c.lineNo);
        if (c.re) {
          if (c.at || c.quote || !commentIds.has(c.re)) {
            addErr('bad-comment', `Invalid reply comment (re="${c.re}")`, c.lineNo);
          }
        }
        if (c.at) {
          if (!/^[1-9][0-9]*$/.test(c.at)) {
            addErr('bad-comment', `Invalid comment line reference at="${c.at}"`, c.lineNo);
          } else {
            const targetLine = parseInt(c.at, 10);
            const blk = blockByLine.get(targetLine);
            if (!blk) {
              addErr('bad-comment', `Comment at=${c.at} does not point to a block start line`, c.lineNo);
            } else if (c.quote) {
              if (!['paragraph', 'heading', 'table'].includes(blk.type) || !blk.text.includes(c.quote)) {
                addErr('bad-comment', `Comment quote "${c.quote}" not found in block at line ${c.at}`, c.lineNo);
              }
            }
          }
        } else if (c.quote) {
          addErr('bad-comment', 'Comment quote requires "at" attribute', c.lineNo);
        }
        if (c.body) {
          scanInlineTokens(c.body, c.lineNo, true);
        }
      });

      // Check %PMD:layout structural validity (LAYOUT.md Section 10.1 / 10.3)
      if (parsed.layout && parsed.layout.trim()) {
        this._validateLayoutSection(parsed.layout, parsed.assets, addErr);
      }

      return {
        valid: errors.length === 0,
        errors,
        warnings,
        fields,
        ids
      };
    }

    static _validateTableFormulasAndTypes(tbl, addErr, registerId, scanInlineTokens, blockByLine) {
      if (!tbl || !tbl.rows || tbl.rows.length === 0) return;
      const numCols = tbl.alignments.length;
      const hasTypedCols = tbl.columns.length === numCols;

      const colIndexByName = new Map();
      const rowIndexByName = new Map();
      tbl.columns.forEach((col, c) => {
        if (col.name) colIndexByName.set(col.name, c);
      });
      tbl.rows.forEach((row, r) => {
        if (row.attr.id) registerId(row.attr.id, row.lineNo);
        if (row.attr.attrs.name) rowIndexByName.set(row.attr.attrs.name, r);
      });

      const bodyCellValues = Array.from({ length: tbl.rows.length }, () => Array(numCols).fill(undefined));
      const allTableText = [];

      // Pass 1: validate cell types & cache numeric fractions
      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        for (let c = 0; c < numCols; c++) {
          const rawCell = row.cells[c];
          const isJoinedSlave = tbl.gridMeta && tbl.gridMeta[r][c].hidden;
          if (isJoinedSlave) {
            bodyCellValues[r][c] = null;
            continue;
          }

          if (row.isHeader || !hasTypedCols || tbl.columns[c].type === 'text') {
            scanInlineTokens(rawCell, row.lineNo);
            allTableText.push(flattenInlineTextForQuote(rawCell));
            bodyCellValues[r][c] = null;
            continue;
          }

          const col = tbl.columns[c];
          if (col.type === 'number') {
            allTableText.push(rawCell.trim());
            const frac = parsePmdNumberToFraction(rawCell, col.decimals);
            if (frac && frac.invalid) {
              addErr('bad-cell', `Invalid number cell "${rawCell}" for column (${col.decimals} decimals)`, row.lineNo);
              bodyCellValues[r][c] = null;
            } else {
              bodyCellValues[r][c] = frac;
            }
          } else if (col.type === 'date') {
            const trimmedDate = rawCell.trim();
            allTableText.push(trimmedDate);
            if (trimmedDate !== '' && !isValidPmdDate(trimmedDate)) {
              addErr('bad-cell', `Invalid date cell "${trimmedDate}"`, row.lineNo);
            }
            bodyCellValues[r][c] = null;
          }
        }
      }

      if (tbl.caption) {
        scanInlineTokens(tbl.caption, tbl.rows[0].lineNo);
      }

      // Register block text on header start line for comments
      if (tbl.rows.length > 0) {
        blockByLine.set(tbl.rows[0].lineNo, { type: 'table', text: allTableText.join('\u0000') });
      }

      if (!hasTypedCols) return;

      // Pass 2: validate formulas (column formulas and row formulas)
      const firstDataRow = tbl.delimiterIdx;
      for (let r = firstDataRow; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        const rowFormula = row.attr.attrs.is;

        for (let c = 0; c < numCols; c++) {
          if (tbl.gridMeta && tbl.gridMeta[r][c].hidden) continue;
          const col = tbl.columns[c];
          if (col.type !== 'number') continue;

          const activeFormula = rowFormula !== undefined ? rowFormula : col.is;
          if (!activeFormula) continue;

          // Row formula applies only to non-empty number cells
          if (rowFormula !== undefined && row.cells[c].trim() === '') continue;

          // Collect "above" slice for row formulas
          let aboveValues = null;
          if (rowFormula !== undefined) {
            aboveValues = [];
            for (let k = r - 1; k >= firstDataRow; k--) {
              if (tbl.rows[k].attr.attrs.is !== undefined) break;
              aboveValues.push(bodyCellValues[k][c]);
            }
            aboveValues.reverse();
          }

          let badRefError = null;
          const result = evaluateFormula(activeFormula, {
            isRowFormula: rowFormula !== undefined,
            currentColName: col.name,
            currentRowName: row.attr.attrs.name,
            aboveValues,
            resolveCell: (cName, rName) => {
              let cIdx = c;
              if (cName !== null && cName !== undefined) {
                if (!colIndexByName.has(cName)) {
                  badRefError = `Unknown column "${cName}" in formula`;
                  return null;
                }
                cIdx = colIndexByName.get(cName);
                if (tbl.columns[cIdx].type !== 'number') {
                  badRefError = `Column "${cName}" is not a number column`;
                  return null;
                }
              }
              let rIdx = r;
              if (rName !== null && rName !== undefined && rowFormula !== undefined) {
                if (!rowIndexByName.has(rName)) {
                  badRefError = `Unknown row "${rName}" in formula`;
                  return null;
                }
                rIdx = rowIndexByName.get(rName);
              } else if (rName && !rowFormula && rName !== row.attr.attrs.name) {
                if (!rowIndexByName.has(rName)) {
                  badRefError = `Unknown row "${rName}" in formula`;
                  return null;
                }
                rIdx = rowIndexByName.get(rName);
              }
              return bodyCellValues[rIdx][cIdx];
            }
          });

          if (badRefError) {
            addErr('bad-formula', badRefError, row.lineNo);
            continue;
          }
          if (result.error) {
            addErr('bad-formula', result.error, row.lineNo);
            continue;
          }

          const cellRaw = row.cells[c].trim();
          if (result.value === null) {
            if (cellRaw !== '') {
              addErr('wrong-value', `Expected empty cell for formula "${activeFormula}", found "${cellRaw}"`, row.lineNo);
            }
          } else {
            const expected = formatFractionHalfAway(result.value, col.decimals);
            if (expected && expected.overflow) {
              addErr('bad-formula', 'Rounded formula result exceeds 18 digits', row.lineNo);
            } else if (cellRaw !== expected) {
              addErr('wrong-value', `Cell value "${cellRaw}" does not match formula "${activeFormula}" (expected "${expected}")`, row.lineNo);
            }
          }
        }
      }
    }

    static _validateLayoutSection(layoutText, assetsMap, addErr) {
      const lines = layoutText.split('\n').filter(l => l.length > 0);
      if (lines.length === 0) return;
      const faces = [];
      let inPage = false;
      let hasFontInForce = false;

      if (!/^version \d+$/.test(lines[0])) {
        addErr('bad-layout', 'First line of %PMD:layout must be "version <n>"', 1);
        return;
      }

      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].split(' ');
        const cmd = parts[0];
        if (cmd === 'face') {
          if (inPage || parts.length !== 2 || !assetsMap.has(parts[1])) {
            addErr('bad-layout', `Invalid layout face record "${lines[i]}"`, i + 1);
          } else {
            faces.push(parts[1]);
          }
        } else if (cmd === 'page') {
          if (parts.length !== 4) {
            addErr('bad-layout', `Invalid layout page record "${lines[i]}"`, i + 1);
          }
          inPage = true;
          hasFontInForce = false;
        } else if (cmd === 'font') {
          if (!inPage || parts.length < 4 || !/^\d+$/.test(parts[1]) || parseInt(parts[1], 10) >= faces.length) {
            addErr('bad-layout', `Invalid layout font record "${lines[i]}"`, i + 1);
          } else {
            hasFontInForce = true;
          }
        } else if (cmd === 'text') {
          if (!inPage || !hasFontInForce || parts.length < 4) {
            addErr('bad-layout', 'Layout text record requires active page and font', i + 1);
          }
        } else if (cmd === 'image') {
          if (!inPage || parts.length !== 6 || !assetsMap.has(parts[5])) {
            addErr('bad-layout', `Invalid layout image record "${lines[i]}"`, i + 1);
          }
        } else if (!['rect', 'anchor', 'comment', 'field', 'heading', 'link', 'block', 'marker', 'lang'].includes(cmd)) {
          addErr('bad-layout', `Unknown layout record "${cmd}"`, i + 1);
        }
      }
    }

    static _findTargetEnd(text, startIdx) {
      let depth = 0;
      for (let i = startIdx; i < text.length; i++) {
        const ch = text[i];
        if (ch === '\\' && i + 1 < text.length) {
          i++;
        } else if (ch === '(') {
          depth++;
          if (depth > 8) return -1;
        } else if (ch === ')') {
          if (depth === 0) return i;
          depth--;
        } else if (/\s/.test(ch)) {
          return -1;
        }
      }
      return -1;
    }

    static _findBalancedBracket(text, startIdx) {
      let depth = 0;
      for (let i = startIdx; i < text.length; i++) {
        if (text[i] === '\\' && i + 1 < text.length) {
          i++;
        } else if (text[i] === '[') {
          depth++;
        } else if (text[i] === ']') {
          depth--;
          if (depth === 0) return i;
        }
      }
      return -1;
    }

    /**
     * Resolve an embedded asset to a safe data URL, restricting allowed MIME types.
     */
    static getAssetDataUrl(asset, allowedTypes = SAFE_IMAGE_TYPES) {
      if (!asset) return null;
      const mime = String(asset.mediaType || '').toLowerCase();
      if (!allowedTypes || !allowedTypes.has(mime)) {
        return null;
      }

      if (mime === 'image/svg+xml') {
        let svgText = asset.encoding === 'base64'
          ? decodeBase64ToUtf8(asset.rawContent)
          : String(asset.rawContent || '');
        if (globalScope.DOMPurify) {
          svgText = globalScope.DOMPurify.sanitize(svgText, {
            USE_PROFILES: { svg: true, svgFilters: true },
            FORBID_TAGS: ['script', 'foreignObject', 'animate', 'set', 'use'],
            FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover', 'xlink:href', 'href']
          });
        } else {
          svgText = svgText
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
            .replace(/\son[a-z]+\s*=/gi, ' data-blocked-handler=');
        }
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
      }

      if (asset.encoding === 'base64') {
        const clean = String(asset.rawContent || '').replace(/[\r\n\s]/g, '');
        if (!clean || !isValidBase64(clean)) return null;
        return `data:${mime};base64,${clean}`;
      }

      return `data:${mime};charset=utf-8,${encodeURIComponent(asset.rawContent || '')}`;
    }

    /**
     * Extract table number display settings from %PMD:style (number-decimal, number-group, number-minus).
     */
    static extractNumberFormat(styleText) {
      if (!styleText) return null;
      const fmt = {};
      const decM = styleText.match(/number-decimal\s*:\s*"([^"]+)"/);
      const grpM = styleText.match(/number-group\s*:\s*(none|"([^"]*)")/);
      const minM = styleText.match(/number-minus\s*:\s*"([^"]+)"/);
      if (decM) fmt.decimal = decM[1];
      if (grpM) fmt.group = grpM[1] === 'none' ? 'none' : grpM[2];
      if (minM) fmt.minus = minM[1];
      return Object.keys(fmt).length ? fmt : null;
    }

    /**
     * Parse %PMD:style into safe CSS scoped strictly to `#preview.pmd-preview`.
     */
    static buildScopedStyleCss(styleText, assetsMap) {
      if (!styleText || !styleText.trim()) return '';
      // Strip CSS comments and disallow backslash escapes anywhere in style blocks
      const stripped = styleText.replace(/\/\*[\s\S]*?\*\//g, '');
      const outRules = [];

      let i = 0;
      const len = stripped.length;
      while (i < len) {
        while (i < len && /\s/.test(stripped[i])) i++;
        if (i >= len) break;

        if (stripped[i] === '@') {
          const braceOpen = stripped.indexOf('{', i);
          if (braceOpen === -1) break;
          const header = stripped.slice(i, braceOpen).trim();
          let depth = 1;
          let j = braceOpen + 1;
          while (j < len && depth > 0) {
            if (stripped[j] === '{') depth++;
            else if (stripped[j] === '}') depth--;
            j++;
          }
          if (depth !== 0) break;
          const blockBody = stripped.slice(braceOpen + 1, j - 1);
          if (/^@font-face$/i.test(header) && !/[{}]/.test(blockBody)) {
            const decls = this._sanitizeFontFaceBlock(blockBody, assetsMap);
            if (decls) outRules.push(`@font-face { ${decls} }`);
          }
          // Non-@font-face at-rules (@page, etc.) are skipped in preview
          i = j;
          continue;
        }

        const braceOpen = stripped.indexOf('{', i);
        if (braceOpen === -1) break;
        const selectorRaw = stripped.slice(i, braceOpen).trim();
        const braceClose = stripped.indexOf('}', braceOpen + 1);
        if (braceClose === -1) break;
        const declRaw = stripped.slice(braceOpen + 1, braceClose).trim();
        i = braceClose + 1;

        if (!selectorRaw || /[{};\\]/.test(selectorRaw) || declRaw.includes('{')) continue;

        const scopedSel = selectorRaw
          .split(',')
          .map(s => this._rewriteSelector(s.trim()))
          .filter(Boolean)
          .join(', ');

        if (!scopedSel) continue;
        const safeDecls = this._sanitizeStyleDeclarations(declRaw);
        if (safeDecls) {
          outRules.push(`${scopedSel} { ${safeDecls} }`);
        }
      }

      return outRules.join('\n');
    }

    static _sanitizeFontFaceBlock(blockBody, assetsMap) {
      const safe = [];
      blockBody.split(';').forEach(decl => {
        const idx = decl.indexOf(':');
        if (idx === -1) return;
        const prop = decl.slice(0, idx).trim().toLowerCase();
        const val = decl.slice(idx + 1).trim();
        if (!prop || !val) return;
        if (prop === 'font-family') {
          if (/^"[A-Za-z0-9 _.,-]{1,100}"$/.test(val)) safe.push(`font-family: ${val}`);
        } else if (prop === 'font-weight') {
          if (/^(?:normal|bold|[1-9]00)$/.test(val)) safe.push(`font-weight: ${val}`);
        } else if (prop === 'font-style') {
          if (/^(?:normal|italic)$/.test(val)) safe.push(`font-style: ${val}`);
        } else if (prop === 'src') {
          const mAsset = val.match(/^url\(\s*asset:([a-z0-9][a-z0-9._-]*)\s*\)$/i);
          if (mAsset && assetsMap && assetsMap.has(mAsset[1])) {
            const url = this.getAssetDataUrl(assetsMap.get(mAsset[1]), SAFE_FONT_TYPES);
            if (url) safe.push(`src: url("${url}")`);
          }
        }
      });
      return safe.join('; ');
    }

    static _rewriteSelector(sel) {
      if (!sel) return '';
      const rawTokens = sel.split(/\s+/).filter(Boolean);
      if (rawTokens.length === 0) return '';

      const tokens = [];
      for (const rawTok of rawTokens) {
        // Closed PMD selector token grammar: [type][#id][.class...]
        if (!/^(?:[a-z][a-z0-9-]*)?(?:[#.][a-zA-Z0-9_-]+)*$/.test(rawTok)) {
          return '';
        }
        const m = rawTok.match(/^([a-z][a-z0-9-]*)?([.#].*)?$/i);
        if (!m) return '';
        const el = (m[1] || '').toLowerCase();
        const rest = (m[2] || '').replace(/#([a-zA-Z0-9_-]+)/g, (_, id) => `#${toSafeDomId(id)}`);

        if (!el) {
          tokens.push(rest);
        } else if (el === 'body') {
          tokens.push(`.pmd-root${rest}`);
        } else if (el === 'field') {
          tokens.push(`input.pmd-field${rest}`);
        } else if (el === 'check') {
          tokens.push(`input.pmd-check${rest}`);
        } else if (el === 'choice') {
          tokens.push(`input.pmd-choice${rest}`);
        } else if (el === 'mark') {
          tokens.push(`mark.pmd-mark${rest}`);
        } else if (el === 'figure') {
          tokens.push(`figure.pmd-figure${rest}`);
        } else if (el === 'page') {
          tokens.push(`.pmd-page-ref${rest}`);
        } else if (RESERVED_ELEMENTS.has(el)) {
          tokens.push(`${el}${rest}`);
        } else {
          tokens.push(`[data-pmd-directive="${el}"]${rest}`);
        }
      }

      if (tokens[0] && tokens[0].startsWith('.pmd-root')) {
        const suffix = tokens[0].slice('.pmd-root'.length);
        tokens[0] = `#preview.pmd-preview${suffix}`;
        return tokens.join(' ');
      }
      return `#preview.pmd-preview ${tokens.join(' ')}`;
    }

    static _sanitizeStyleDeclarations(declRaw) {
      const safe = [];
      declRaw.split(';').forEach(decl => {
        const idx = decl.indexOf(':');
        if (idx === -1) return;
        const prop = decl.slice(0, idx).trim().toLowerCase();
        const val = decl.slice(idx + 1).trim();
        if (!ALLOWED_CSS_PROPS.has(prop)) return;
        if (
          !val ||
          /[\u0000-\u001f\\{}();<>]|!important|\burl\b|\bexpression\b|\bvar\b|javascript:|data:/i.test(val)
        ) {
          return;
        }
        if (prop.startsWith('number-') || prop === 'orphans' || prop === 'widows' || prop.startsWith('break-')) {
          return; // non-CSS or print layout hints
        }
        safe.push(`${prop}: ${val}`);
      });
      return safe.join('; ');
    }

    /**
     * Render PMD 0.1 body into HTML using `marked` for CommonMark subsets.
     */
    static renderBody(parsed, markedInstance) {
      const body = typeof parsed === 'string' ? parsed : (parsed.body || '');
      if (!body.trim()) {
        return '<p class="preview-placeholder">No PMD content to preview yet.</p>';
      }
      const numFormat = parsed && parsed.style ? this.extractNumberFormat(parsed.style) : null;
      const assets = parsed && parsed.assets ? parsed.assets : new Map();
      const formMap = parsed && parsed.form ? parsed.form : new Map();

      const ctx = {
        marked: markedInstance,
        assets,
        form: formMap,
        numFormat
      };

      const rawHtml = this._renderBlockLines(body.split('\n'), 1, ctx);
      // Resolve post-inline tokens inside headings or links if needed (already handled inside blocks)
      return rawHtml;
    }

    static _renderBlockLines(lines, baseLineNum, ctx) {
      const chunks = [];
      let i = 0;

      const flushMarkdownBuffer = (buf) => {
        if (buf.length === 0) return;
        const rawText = buf.join('\n');
        buf.length = 0;
        if (!rawText.trim()) return;
        chunks.push(this._renderCommonMarkSlice(rawText, ctx));
      };

      const mdBuffer = [];
      let inCodeFence = false;
      let fenceLen = 0;

      while (i < lines.length) {
        const line = lines[i];
        const absLine = baseLineNum + i;
        const trimmed = line.trim();

        if (inCodeFence) {
          mdBuffer.push(line);
          const closeM = trimmed.match(/^(`{3,})$/);
          if (closeM && closeM[1].length >= fenceLen) {
            inCodeFence = false;
            fenceLen = 0;
          }
          i++;
          continue;
        }

        const openFenceM = trimmed.match(/^(`{3,})/);
        if (openFenceM) {
          inCodeFence = true;
          fenceLen = openFenceM[1].length;
          mdBuffer.push(line);
          i++;
          continue;
        }

        // Container directive ::: name {attrs}
        const mDir = trimmed.match(/^(:{3,})\s+([a-z][a-z0-9-]*)(?:\s+(.*))?$/);
        if (mDir) {
          flushMarkdownBuffer(mdBuffer);
          const dLen = mDir[1].length;
          const dName = mDir[2];
          const attr = mDir[3] ? parseAttributes(mDir[3]) : { id: null, classes: [], attrs: {}, valid: true };
          const startLine = absLine;
          const innerLines = [];
          i++;
          const closeRe = new RegExp(`^:{${dLen},}\\s*$`);
          while (i < lines.length && !closeRe.test(lines[i].trim())) {
            innerLines.push(lines[i]);
            i++;
          }
          if (i < lines.length) i++; // skip closing :::

          if (dName === 'table') {
            const tbl = parseTableDirectiveBlock(innerLines, attr, startLine);
            chunks.push(this._renderPmdTable(tbl, ctx));
          } else if (dName === 'figure') {
            chunks.push(this._renderPmdFigure(innerLines, attr, startLine, ctx));
          } else {
            chunks.push(this._renderPmdDirective(dName, innerLines, attr, startLine, ctx));
          }
          continue;
        }

        // Leaf directive :: name {attrs}
        const mLeaf = trimmed.match(/^::\s+([a-z][a-z0-9-]*)(?:\s+(.*))?$/);
        if (mLeaf) {
          flushMarkdownBuffer(mdBuffer);
          const dName = mLeaf[1];
          const attr = mLeaf[2] ? parseAttributes(mLeaf[2]) : { id: null, classes: [], attrs: {}, valid: true };
          if (dName === 'page-break' || dName === 'pagebreak') {
            chunks.push('<div class="html2pdf__page-break page-break" aria-hidden="true"></div>');
          } else {
            const idAttr = attr.id ? ` id="${escapeHtml(toSafeDomId(attr.id))}" data-pmd-id="${escapeHtml(attr.id)}"` : '';
            const cls = escapeHtml(['pmd-leaf-directive', `pmd-dir-${dName}`, ...attr.classes].join(' '));
            const langAttr = attr.attrs.lang ? ` lang="${escapeHtml(attr.attrs.lang)}"` : '';
            chunks.push(`<div${idAttr} class="${cls}" data-pmd-directive="${escapeHtml(dName)}"${langAttr}></div>`);
          }
          i++;
          continue;
        }

        // Heading with optional attribute block
        const mHead = line.match(/^(#{1,6}) (.*)$/);
        if (mHead) {
          flushMarkdownBuffer(mdBuffer);
          const level = mHead[1].length;
          let headingText = mHead[2];
          let attrSpec = { id: null, classes: [], attrs: {}, valid: false };
          const braceIdx = headingText.search(/(?:^|\s)\{/);
          if (braceIdx !== -1) {
            const actualBrace = headingText[braceIdx] === '{' ? braceIdx : braceIdx + 1;
            const parsedAttr = parseAttributes(headingText.slice(actualBrace).trim());
            if (parsedAttr.valid) {
              attrSpec = parsedAttr;
              headingText = headingText.slice(0, actualBrace).trim();
            }
          }
          const idAttr = attrSpec.id ? ` id="${escapeHtml(toSafeDomId(attrSpec.id))}" data-pmd-id="${escapeHtml(attrSpec.id)}"` : '';
          const clsAttr = attrSpec.classes.length ? ` class="${escapeHtml(attrSpec.classes.join(' '))}"` : '';
          const langAttr = attrSpec.attrs.lang ? ` lang="${escapeHtml(attrSpec.attrs.lang)}"` : '';
          const innerHtml = this._renderInlineSlice(headingText, ctx);
          chunks.push(`<h${level}${idAttr}${clsAttr}${langAttr} data-pmd-line="${absLine}">${innerHtml}</h${level}>`);
          i++;
          continue;
        }

        // Standalone pipe table outside ::: table (supports multi-row headers!)
        if (line.trimStart().startsWith('|') && i + 1 < lines.length) {
          let lookahead = i + 1;
          let hasDelim = false;
          while (lookahead < lines.length && lines[lookahead].trimStart().startsWith('|')) {
            const sp = splitPipeRow(lines[lookahead].trimStart());
            if (sp && isDelimiterRow(sp.cells)) {
              hasDelim = true;
              break;
            }
            lookahead++;
          }
          if (hasDelim) {
            flushMarkdownBuffer(mdBuffer);
            const tblLines = [];
            while (i < lines.length && lines[i].trimStart().startsWith('|')) {
              tblLines.push(lines[i].trimStart());
              i++;
            }
            const tbl = parseTableDirectiveBlock(tblLines, { id: null, classes: [], attrs: {} }, absLine);
            tbl.isStandalone = true;
            chunks.push(this._renderPmdTable(tbl, ctx));
            continue;
          }
        }

        mdBuffer.push(line);
        i++;
      }

      flushMarkdownBuffer(mdBuffer);
      return chunks.join('\n');
    }

    static _renderPmdFigure(innerLines, attr, startLine, ctx) {
      const idAttr = attr.id ? ` id="${escapeHtml(toSafeDomId(attr.id))}" data-pmd-id="${escapeHtml(attr.id)}"` : '';
      const clsAttr = escapeHtml(['pmd-figure', ...attr.classes].join(' '));
      const langAttr = attr.attrs.lang ? ` lang="${escapeHtml(attr.attrs.lang)}"` : '';

      // Promote trailing caption paragraph to <figcaption> using linear indexing (no ReDoS)
      const innerHtml = this._renderBlockLines(innerLines, startLine + 1, ctx);
      let wrapped = innerHtml;
      const trimmedEnd = innerHtml.trimEnd();
      if (trimmedEnd.endsWith('</p>')) {
        const lastP = trimmedEnd.lastIndexOf('<p>');
        if (lastP !== -1) {
          const capInner = trimmedEnd.slice(lastP + 3, -4);
          const before = trimmedEnd.slice(0, lastP);
          if (before.includes('<p>') || !/<img\b/i.test(capInner)) {
            wrapped = `${before}<figcaption>${capInner}</figcaption>`;
          }
        }
      }

      return `<figure${idAttr} class="${clsAttr}" data-pmd-directive="figure"${langAttr}>${wrapped}</figure>`;
    }

    static _renderPmdDirective(name, innerLines, attr, startLine, ctx) {
      const idAttr = attr.id ? ` id="${escapeHtml(toSafeDomId(attr.id))}" data-pmd-id="${escapeHtml(attr.id)}"` : '';
      const clsAttr = escapeHtml(['pmd-directive', `pmd-dir-${name}`, ...attr.classes].join(' '));
      const langAttr = attr.attrs.lang ? ` lang="${escapeHtml(attr.attrs.lang)}"` : '';
      const bodyHtml = this._renderBlockLines(innerLines, startLine + 1, ctx);

      const alertLabels = { note: 'NOTE', tip: 'TIP', important: 'IMPORTANT', warning: 'WARNING', caution: 'CAUTION' };
      const labelHtml = Object.prototype.hasOwnProperty.call(alertLabels, name)
        ? `<div class="pmd-directive-title">${alertLabels[name]}</div>`
        : '';

      return `<div${idAttr} class="${clsAttr}" data-pmd-directive="${escapeHtml(name)}"${langAttr}>${labelHtml}${bodyHtml}</div>`;
    }

    static _renderPmdTable(tbl, ctx) {
      if (!tbl || !tbl.rows || tbl.rows.length === 0) return '';
      const idAttr = tbl.id ? ` id="${escapeHtml(toSafeDomId(tbl.id))}" data-pmd-id="${escapeHtml(tbl.id)}"` : '';
      const clsList = ['pmd-table', ...(tbl.classes || [])];
      const clsAttr = ` class="${escapeHtml(clsList.join(' '))}"`;

      let captionHtml = '';
      if (tbl.caption) {
        const capSide = tbl.captionPosition === 'before' ? 'top' : 'bottom';
        captionHtml = `<caption class="pmd-caption-${capSide}">${this._renderInlineSlice(tbl.caption, ctx)}</caption>`;
      }

      const numCols = tbl.alignments.length;
      const headerCount = tbl.delimiterIdx !== -1 ? tbl.delimiterIdx : 1;
      const headRows = [];
      const bodyRows = [];

      for (let r = 0; r < tbl.rows.length; r++) {
        const row = tbl.rows[r];
        const rowIdAttr = row.attr && row.attr.id
          ? ` id="${escapeHtml(toSafeDomId(row.attr.id))}" data-pmd-id="${escapeHtml(row.attr.id)}"`
          : '';
        const rowClsAttr = row.attr && row.attr.classes && row.attr.classes.length
          ? ` class="${escapeHtml(row.attr.classes.join(' '))}"`
          : '';

        const cellsHtml = [];
        for (let c = 0; c < numCols; c++) {
          const meta = tbl.gridMeta ? tbl.gridMeta[r][c] : { colspan: 1, rowspan: 1, hidden: false };
          if (meta.hidden) continue;

          const isHeaderCell = r < headerCount || c < (tbl.headerColumns || 0);
          const tag = isHeaderCell ? 'th' : 'td';
          const colSpec = tbl.columns && tbl.columns[c];
          const align = tbl.alignments[c] || 'left';
          const cellClasses = [`pmd-align-${align}`];
          if (colSpec && colSpec.classes) cellClasses.push(...colSpec.classes);

          const colspanAttr = meta.colspan > 1 ? ` colspan="${meta.colspan}"` : '';
          const rowspanAttr = meta.rowspan > 1 ? ` rowspan="${meta.rowspan}"` : '';

          let rawCell = row.cells[c];
          // Literal \< and \^ inside table directives
          if (!tbl.isStandalone && (rawCell === '\\<' || rawCell === '\\^')) {
            rawCell = rawCell.slice(1);
          }

          let inner = '';
          let rawValAttr = '';
          if (!isHeaderCell && colSpec && colSpec.type === 'number' && NUMBER_CELL_RE.test(rawCell.trim())) {
            const rawNum = rawCell.trim();
            rawValAttr = ` data-raw-value="${escapeHtml(rawNum)}"`;
            inner = escapeHtml(formatNumberForDisplay(rawNum, ctx.numFormat));
          } else {
            inner = this._renderInlineSlice(rawCell, ctx);
          }

          cellsHtml.push(`<${tag} class="${escapeHtml(cellClasses.join(' '))}"${colspanAttr}${rowspanAttr}${rawValAttr}>${inner}</${tag}>`);
        }

        const trHtml = `<tr${rowIdAttr}${rowClsAttr}>${cellsHtml.join('')}</tr>`;
        if (r < headerCount) headRows.push(trHtml);
        else bodyRows.push(trHtml);
      }

      const theadHtml = headRows.length ? `<thead>${headRows.join('')}</thead>` : '';
      const tbodyHtml = bodyRows.length ? `<tbody>${bodyRows.join('')}</tbody>` : '';
      return `<table${idAttr}${clsAttr}>${captionHtml}${theadHtml}${tbodyHtml}</table>`;
    }

    static _renderCommonMarkSlice(markdownText, ctx) {
      const { protectedText, placeholders } = this._protectAndPreprocessInlines(markdownText, ctx, true);

      let html = '';
      if (ctx.marked) {
        html = ctx.marked.parse(protectedText, { breaks: false, gfm: false });
      } else {
        html = `<p>${escapeHtml(protectedText).replace(/\n\n+/g, '</p><p>')}</p>`;
      }

      // Restore placeholders
      for (const [token, replacement] of placeholders.entries()) {
        html = html.split(token).join(replacement);
      }
      return html;
    }

    static _renderInlineSlice(inlineText, ctx) {
      if (!inlineText) return '';
      const { protectedText, placeholders } = this._protectAndPreprocessInlines(inlineText, ctx, false);

      let html = '';
      if (ctx.marked && typeof ctx.marked.parseInline === 'function') {
        html = ctx.marked.parseInline(protectedText, { breaks: false, gfm: false });
      } else if (ctx.marked) {
        html = ctx.marked.parse(protectedText, { breaks: false, gfm: false })
          .replace(/^<p>([\s\S]*)<\/p>\s*$/i, '$1');
      } else {
        html = escapeHtml(protectedText);
      }

      for (const [token, replacement] of placeholders.entries()) {
        html = html.split(token).join(replacement);
      }
      return html;
    }

    /**
     * Protect fenced code blocks & inline code spans, then convert PMD inlines:
     * trailing `\` hard breaks, `![alt](asset:id)`, `[t](url)`, `:dir[content]{attrs}`.
     */
    static _protectAndPreprocessInlines(text, ctx, allowFences) {
      const placeholders = new Map();
      const nonce = createNonce();
      let counter = 0;
      const makeToken = (htmlReplacement) => {
        const key = `\uE000PMD_${nonce}_${counter++}\uE001`;
        placeholders.set(key, htmlReplacement);
        return key;
      };

      let working = String(text || '');

      // 1. Protect fenced code blocks first if multi-line block mode
      if (allowFences) {
        working = working.replace(/^( {0,3})(`{3,})([^\n]*)\n([\s\S]*?)^\1`{3,}\s*$/gm, (full) => {
          if (ctx.marked) {
            return makeToken(ctx.marked.parse(full, { breaks: false, gfm: false }));
          }
          return makeToken(`<pre><code>${escapeHtml(full)}</code></pre>`);
        });
      }

      // 2. Protect inline code spans `...` (with \| unescape inside pipe cell if needed)
      working = working.replace(/(`+)([\s\S]*?)\1/g, (full, ticks, codeBody) => {
        const cleanBody = codeBody.replace(/\\\|/g, '|');
        return makeToken(`<code>${escapeHtml(cleanBody)}</code>`);
      });

      // 3. Convert PMD hard breaks (`\` at end of line)
      if (allowFences) {
        working = working.replace(/\\\n/g, () => makeToken('<br>'));
      }

      // 4. Convert PMD images ![alt](asset:id) or fallback
      working = working.replace(/!\[([^\]\r\n]{0,500})\]\((asset:[a-z0-9][a-z0-9._-]*)\)/g, (_, alt, target) => {
        const assetId = target.slice(6);
        const asset = ctx.assets && ctx.assets.get(assetId);
        const dataUrl = this.getAssetDataUrl(asset, SAFE_IMAGE_TYPES);
        if (dataUrl) {
          return makeToken(`<img src="${dataUrl}" alt="${escapeHtml(alt)}" class="pmd-image">`);
        }
        return makeToken(`<span class="pmd-missing-asset">[Missing asset: ${escapeHtml(assetId)}]</span>`);
      });

      // 5. Convert inline directives :name[content]{attrs}
      working = this._replaceInlineDirectives(working, ctx, makeToken);

      return { protectedText: working, placeholders };
    }

    static _replaceInlineDirectives(text, ctx, makeToken) {
      let out = '';
      let i = 0;
      const len = text.length;

      while (i < len) {
        if (text[i] === '\\' && i + 1 < len) {
          out += text.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (text[i] === ':' && (i === 0 || !/[A-Za-z0-9:]/.test(text[i - 1]))) {
          const rest = text.slice(i + 1);
          const m = rest.match(/^([a-z][a-z0-9-]*)(\[|\{)/);
          if (m) {
            const name = m[1];
            let cur = i + 1 + name.length;
            let content = '';
            let hasContent = false;
            if (text[cur] === '[') {
              const brEnd = this._findBalancedBracket(text, cur);
              if (brEnd !== -1) {
                hasContent = true;
                content = text.slice(cur + 1, brEnd);
                cur = brEnd + 1;
              }
            }
            let attr = { id: null, classes: [], attrs: {}, valid: true };
            let hasAttrs = false;
            if (text[cur] === '{') {
              const braceEnd = findAttrBlockEnd(text, cur);
              if (braceEnd !== -1) {
                attr = parseAttributes(text.slice(cur, braceEnd + 1));
                if (attr.valid) {
                  hasAttrs = true;
                  cur = braceEnd + 1;
                }
              }
            }
            if (hasContent || hasAttrs) {
              out += makeToken(this._renderSingleInlineDirective(name, content, hasContent, attr, ctx));
              i = cur;
              continue;
            }
          }
        }
        out += text[i];
        i++;
      }
      return out;
    }

    static _renderSingleInlineDirective(name, content, hasContent, attr, ctx) {
      const idAttr = attr.id ? ` id="${escapeHtml(toSafeDomId(attr.id))}" data-pmd-id="${escapeHtml(attr.id)}"` : '';
      const langAttr = attr.attrs.lang ? ` lang="${escapeHtml(attr.attrs.lang)}"` : '';
      const extraClasses = attr.classes && attr.classes.length ? ' ' + attr.classes.map(escapeHtml).join(' ') : '';

      if (name === 'field') {
        const fName = attr.attrs.name || '';
        const val = (ctx.form && ctx.form.get(fName)) || '';
        return `<input type="text" class="pmd-field${extraClasses}"${idAttr} data-pmd-field="${escapeHtml(fName)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(fName)}" aria-label="${escapeHtml(fName || 'Form field')}">`;
      }

      if (name === 'check') {
        const fName = attr.attrs.name || '';
        const checked = ctx.form && ctx.form.get(fName) === 'yes' ? ' checked' : '';
        return `<input type="checkbox" class="pmd-check${extraClasses}"${idAttr} data-pmd-check="${escapeHtml(fName)}"${checked} aria-label="${escapeHtml(fName || 'Checkbox')}">`;
      }

      if (name === 'choice') {
        const fName = attr.attrs.name || '';
        const val = attr.attrs.value || '';
        const checked = ctx.form && ctx.form.get(fName) === val ? ' checked' : '';
        return `<input type="radio" class="pmd-choice${extraClasses}"${idAttr} name="pmd-choice-${escapeHtml(fName)}" data-pmd-choice="${escapeHtml(fName)}" value="${escapeHtml(val)}"${checked} aria-label="${escapeHtml(fName)}: ${escapeHtml(val)}">`;
      }

      if (name === 'page') {
        const targetId = attr.attrs.of || '';
        return `<a href="#${escapeHtml(toSafeDomId(targetId))}" class="pmd-page-ref${extraClasses}"${idAttr} data-pmd-page-of="${escapeHtml(targetId)}" title="Page reference to #${escapeHtml(targetId)}">§&nbsp;${escapeHtml(targetId)}</a>`;
      }

      const renderedContent = hasContent ? this._renderInlineSlice(content, ctx) : '';
      if (name === 'mark') {
        return `<mark${idAttr} class="pmd-mark${extraClasses}"${langAttr}>${renderedContent}</mark>`;
      }

      return `<span${idAttr} class="pmd-inline pmd-inline-${escapeHtml(name)}${extraClasses}" data-pmd-inline="${escapeHtml(name)}"${langAttr}>${renderedContent}</span>`;
    }

    /**
     * Render %PMD:comments into threaded annotation cards below the preview body.
     */
    static renderComments(parsed, markedInstance) {
      if (!parsed || !parsed.comments || parsed.comments.length === 0) return '';
      const ctx = { marked: markedInstance, assets: parsed.assets, form: parsed.form, numFormat: null };

      const topLevel = [];
      const repliesByParent = new Map();
      parsed.comments.forEach(c => {
        if (c.re) {
          if (!repliesByParent.has(c.re)) repliesByParent.set(c.re, []);
          repliesByParent.get(c.re).push(c);
        } else {
          topLevel.push(c);
        }
      });

      const renderOne = (c, isReply) => {
        const cls = isReply ? 'pmd-comment pmd-comment-reply' : 'pmd-comment';
        const idAttr = c.id ? ` id="${escapeHtml(toSafeDomId(c.id))}" data-pmd-id="${escapeHtml(c.id)}"` : '';
        const metaBits = [];
        if (c.by) metaBits.push(`<strong class="pmd-comment-author">${escapeHtml(c.by)}</strong>`);
        if (c.date) metaBits.push(`<span class="pmd-comment-date">${escapeHtml(c.date)}</span>`);
        if (c.at) metaBits.push(`<span class="pmd-comment-loc">Ln ${escapeHtml(c.at)}</span>`);

        const quoteHtml = c.quote
          ? `<div class="pmd-comment-quote">“${escapeHtml(c.quote)}”</div>`
          : '';
        const bodyHtml = c.body
          ? `<div class="pmd-comment-body">${this._renderBlockLines(c.body.split('\n'), 1, ctx)}</div>`
          : '';

        const children = (c.id && repliesByParent.get(c.id)) || [];
        const repliesHtml = children.map(r => renderOne(r, true)).join('');

        return `<div${idAttr} class="${cls}">
          <div class="pmd-comment-header">${metaBits.join('')}</div>
          ${quoteHtml}${bodyHtml}${repliesHtml}
        </div>`;
      };

      const cards = topLevel.map(c => renderOne(c, false)).join('\n');
      return `<section class="pmd-comments-section" aria-label="Document Comments">
        <h3 class="pmd-comments-heading">Comments (${parsed.comments.length})</h3>
        ${cards}
      </section>`;
    }

    /**
     * Serialize structured PMD doc back into a valid UTF-8 LF container string.
     */
    static serialize(doc) {
      const out = [];
      out.push(`%PMD-${doc.version || '0.1'}`);

      // 1. %PMD:meta
      out.push('%PMD:meta');
      const metaLines = [];
      if (Array.isArray(doc.metaEntries) && doc.metaEntries.length > 0) {
        doc.metaEntries.forEach(entry => {
          if (entry && KEY_RE.test(entry.key) && String(entry.value || '').trim()) {
            metaLines.push(`${entry.key}: ${String(entry.value).trim().replace(/\r?\n/g, ' ')}`);
          }
        });
      } else if (doc.meta) {
        if (doc.meta.title) metaLines.push(`title: ${doc.meta.title}`);
        (doc.meta.authors || []).forEach(a => metaLines.push(`author: ${a}`));
        if (doc.meta.date) metaLines.push(`date: ${doc.meta.date}`);
        if (doc.meta.lang) metaLines.push(`lang: ${doc.meta.lang}`);
        if (doc.meta.subject) metaLines.push(`subject: ${doc.meta.subject}`);
        (doc.meta.keywords || []).forEach(k => metaLines.push(`keyword: ${k}`));
        (doc.meta.extra || []).forEach(e => {
          if (e && KEY_RE.test(e.key) && e.value) metaLines.push(`${e.key}: ${e.value}`);
        });
      }
      if (metaLines.length > 0) out.push(metaLines.join('\n'));

      // 2. %PMD:body
      out.push('%PMD:body');
      const normalizedBody = String(doc.body || '').replace(/\r\n?/g, '\n');
      if (normalizedBody.length > 0) {
        out.push(escapeForSerialize(normalizedBody));
      }

      // 3. %PMD:style (optional)
      if (doc.style && doc.style.trim()) {
        out.push('%PMD:style');
        out.push(escapeForSerialize(doc.style.replace(/\r\n?/g, '\n').trimEnd()));
      }

      // 4. %PMD:asset (optional, repeatable)
      const assetList = doc.assetList && doc.assetList.length
        ? doc.assetList
        : (doc.assets ? Array.from(doc.assets.values()) : []);
      assetList.forEach(asset => {
        if (!asset || !ASSET_ID_RE.test(String(asset.id || ''))) return;
        const safeMedia = String(asset.mediaType || '').replace(/[\r\n\s]/g, '');
        const safeEnc = asset.encoding === 'utf8' ? 'utf8' : 'base64';
        if (!safeMedia) return;
        out.push(`%PMD:asset ${asset.id} ${safeMedia} ${safeEnc}`);
        if (asset.encoding === 'base64') {
          const wrapped = wrapBase64(asset.rawContent, 76);
          if (wrapped) out.push(wrapped);
        } else {
          const utf8Content = escapeForSerialize(String(asset.rawContent || '').replace(/\r\n?/g, '\n'));
          if (utf8Content) out.push(utf8Content);
        }
      });

      // 5. %PMD:layout (only if explicitly valid / unmodified)
      if (doc.layoutValid && doc.layout && doc.layout.trim()) {
        out.push('%PMD:layout');
        out.push(doc.layout.replace(/\r\n?/g, '\n').trimEnd());
      }

      // 6. %PMD:form (optional)
      if (doc.form && doc.form.size > 0) {
        const formLines = [];
        for (const [k, v] of doc.form.entries()) {
          const cleanV = String(v == null ? '' : v).replace(/\r?\n/g, ' ').trim();
          if (KEY_RE.test(k) && cleanV !== '') {
            formLines.push(`${k}: ${cleanV}`);
          }
        }
        if (formLines.length > 0) {
          out.push('%PMD:form');
          out.push(formLines.join('\n'));
        }
      }

      // 7. %PMD:comments (optional)
      if (doc.commentsText && doc.commentsText.trim()) {
        out.push('%PMD:comments');
        out.push(escapeForSerialize(doc.commentsText.replace(/\r\n?/g, '\n').trimEnd()));
      }

      // 8. %PMD:signature (optional)
      if (doc.signatureHeader || (doc.signature && doc.signature.trim())) {
        out.push(`%PMD:signature${doc.signatureHeader ? ' ' + doc.signatureHeader : ''}`);
        if (doc.signature && doc.signature.trim()) {
          out.push(doc.signature.replace(/\r\n?/g, '\n').trimEnd());
        }
      }

      // 9. %PMD:end
      out.push('%PMD:end');
      return out.join('\n') + '\n';
    }

    /**
     * Build a metaEntries array cleanly from a structured meta object.
     */
    static syncMetaEntries(meta) {
      const entries = [];
      if (meta.title && meta.title.trim()) entries.push({ key: 'title', value: meta.title.trim() });
      (meta.authors || []).forEach(a => {
        if (a && a.trim()) entries.push({ key: 'author', value: a.trim() });
      });
      if (meta.date && meta.date.trim()) entries.push({ key: 'date', value: meta.date.trim() });
      if (meta.lang && meta.lang.trim()) entries.push({ key: 'lang', value: meta.lang.trim() });
      if (meta.subject && meta.subject.trim()) entries.push({ key: 'subject', value: meta.subject.trim() });
      (meta.keywords || []).forEach(k => {
        if (k && k.trim()) entries.push({ key: 'keyword', value: k.trim() });
      });
      (meta.extra || []).forEach(e => {
        if (e && KEY_RE.test(e.key) && String(e.value || '').trim()) {
          entries.push({ key: e.key, value: String(e.value).trim() });
        }
      });
      return entries;
    }

    /**
     * Convert standard GFM/Markdown (or update an active PMD state) into a valid PMD 0.1 container.
     */
    static convertGfmToPmd(markdown, options = {}) {
      const fileName = options.fileName || 'Document.pmd';
      const previewEl = options.previewElement || null;
      const existing = options.existingPmdState || null;
      const warnings = [];

      // If caller passed a raw %PMD-0.1 document in the editor textarea
      if (this.isPmd(markdown) && (!existing || !existing.isPmd)) {
        const parsedRaw = this.parse(markdown);
        const validation = this.validate(parsedRaw);
        return {
          doc: parsedRaw,
          text: this.serialize(parsedRaw),
          validation,
          warnings
        };
      }

      if (existing && existing.isPmd) {
        const cloned = {
          ...existing,
          isPmd: true,
          body: String(markdown || '').replace(/\r\n?/g, '\n'),
          layoutValid: existing.body === String(markdown || '').replace(/\r\n?/g, '\n') ? existing.layoutValid : false,
          assets: new Map(existing.assets || []),
          assetList: Array.from((existing.assets && existing.assets.values()) || existing.assetList || []),
          form: new Map(existing.form || []),
          meta: {
            title: existing.meta?.title || '',
            authors: [...(existing.meta?.authors || [])],
            date: existing.meta?.date || '',
            lang: existing.meta?.lang || '',
            subject: existing.meta?.subject || '',
            keywords: [...(existing.meta?.keywords || [])],
            extra: [...(existing.meta?.extra || [])]
          }
        };
        cloned.metaEntries = this.syncMetaEntries(cloned.meta);
        const validation = this.validate(cloned);
        return {
          doc: cloned,
          text: this.serialize(cloned),
          validation,
          warnings
        };
      }

      // Convert GFM -> strict PMD 0.1
      const lfSource = String(markdown || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      const assets = new Map();
      const assetList = [];
      const form = new Map();

      let title = '';
      const mH1 = lfSource.match(/^#\s+([^\n]+)/m);
      if (mH1) {
        title = mH1[1].replace(/\s*\{[^}]*\}\s*$/, '').replace(/[*_`]/g, '').trim();
      } else {
        title = fileName.replace(/\.(md|markdown|pmd|txt|pdf|docx)$/i, '').trim() || 'Untitled';
      }

      const today = new Date().toISOString().slice(0, 10);
      const meta = {
        title,
        authors: [],
        date: today,
        lang: 'en',
        subject: '',
        keywords: [],
        extra: []
      };

      // Step 1: Normalize fences (~~~ -> ```), protect code blocks
      const fenceNonce = createNonce();
      const fencePlaceholders = new Map();
      let fenceSeq = 0;
      const rawLines = lfSource.split('\n');
      const normalizedFenceLines = [];
      let activeFenceChar = null;
      let activeFenceCount = 0;
      let currentFenceLines = [];
      let currentFenceLang = '';

      for (let i = 0; i < rawLines.length; i++) {
        const line = rawLines[i];
        if (!activeFenceChar) {
          const m = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
          if (m) {
            activeFenceChar = m[1][0];
            activeFenceCount = m[1].length;
            currentFenceLang = (m[2] || '').trim();
            currentFenceLines = [];
            continue;
          }
          normalizedFenceLines.push(line);
        } else {
          const closeRe = new RegExp(`^\\s{0,3}${activeFenceChar}{${activeFenceCount},}\\s*$`);
          if (closeRe.test(line)) {
            const ticks = '`'.repeat(Math.max(3, activeFenceCount));
            const block = `${ticks}${currentFenceLang}\n${currentFenceLines.join('\n')}\n${ticks}`;
            const tok = `\uE000PMDFENCE_${fenceNonce}_${fenceSeq++}\uE001`;
            fencePlaceholders.set(tok, block);
            normalizedFenceLines.push(tok);
            activeFenceChar = null;
          } else {
            currentFenceLines.push(line);
          }
        }
      }
      if (activeFenceChar) {
        // Close unclosed fence gracefully
        const ticks = '`'.repeat(Math.max(3, activeFenceCount));
        const block = `${ticks}${currentFenceLang}\n${currentFenceLines.join('\n')}\n${ticks}`;
        const tok = `\uE000PMDFENCE_${fenceNonce}_${fenceSeq++}\uE001`;
        fencePlaceholders.set(tok, block);
        normalizedFenceLines.push(tok);
      }

      // Step 2: Convert GFM block constructs line-by-line
      const outLines = [];
      let taskCounter = 1;
      let assetCounter = 1;
      const usedHeadingIds = new Set();

      const registerExternalImageAsAsset = (alt, url) => {
        const baseId = `img-${assetCounter++}`;
        // 1. Inline data URL
        const mBase64 = url.match(/^data:(image\/(?:png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
        if (mBase64) {
          const mime = mBase64[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : mBase64[1].toLowerCase();
          const b64 = mBase64[2].replace(/\s+/g, '');
          const asset = { id: baseId, mediaType: mime, encoding: 'base64', rawContent: b64 };
          assets.set(baseId, asset);
          assetList.push(asset);
          return baseId;
        }
        const mSvg = url.match(/^data:image\/svg\+xml(;charset=utf-8)?,(.*)$/i);
        if (mSvg) {
          let svgRaw = mSvg[2];
          try { svgRaw = decodeURIComponent(svgRaw); } catch (_) { /* keep */ }
          const asset = { id: baseId, mediaType: 'image/svg+xml', encoding: 'utf8', rawContent: svgRaw };
          assets.set(baseId, asset);
          assetList.push(asset);
          return baseId;
        }

        // 2. Loaded preview <img> canvas capture when browser DOM is available
        if (previewEl && typeof document !== 'undefined') {
          const imgs = previewEl.querySelectorAll('img');
          for (const imgEl of imgs) {
            const attrSrc = imgEl.getAttribute('src') || '';
            if ((attrSrc === url || imgEl.src === url) && imgEl.complete && imgEl.naturalWidth > 0) {
              try {
                const canvas = document.createElement('canvas');
                canvas.width = imgEl.naturalWidth;
                canvas.height = imgEl.naturalHeight;
                const ctx2d = canvas.getContext('2d');
                ctx2d.drawImage(imgEl, 0, 0);
                const pngDataUrl = canvas.toDataURL('image/png');
                const pngB64 = pngDataUrl.split(',')[1];
                if (pngB64) {
                  const asset = { id: baseId, mediaType: 'image/png', encoding: 'base64', rawContent: pngB64 };
                  assets.set(baseId, asset);
                  assetList.push(asset);
                  return baseId;
                }
              } catch (_) {
                // Canvas tainted by CORS; fall back to SVG placeholder
              }
            }
          }
        }

        // 3. Offline SVG placeholder (keeps PMD 0.1 strictly free of external-image errors)
        warnings.push(`Embedded offline placeholder for external image: ${url}`);
        const label = escapeHtml(alt || 'External Image');
        const shortUrl = escapeHtml(url.length > 64 ? url.slice(0, 61) + '...' : url);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="120" viewBox="0 0 480 120">
  <rect width="480" height="120" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>
  <text x="240" y="52" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="600" fill="#334155">${label}</text>
  <text x="240" y="78" text-anchor="middle" font-family="monospace" font-size="11" fill="#64748b">${shortUrl}</text>
</svg>`;
        const asset = { id: baseId, mediaType: 'image/svg+xml', encoding: 'utf8', rawContent: svg };
        assets.set(baseId, asset);
        assetList.push(asset);
        return baseId;
      };

      const transformInlinesToPmd = (line) => {
        // Protect inline code spans
        const codeSpans = new Map();
        const codeNonce = createNonce();
        let cIdx = 0;
        let s = line.replace(/(`+)([\s\S]*?)\1/g, (m) => {
          const tok = `\uE000PMDCODE_${codeNonce}_${cIdx++}\uE001`;
          codeSpans.set(tok, m);
          return tok;
        });

        // Strip trailing HTML comments (outside pagebreaks already converted)
        s = s.replace(/<!--[\s\S]*?-->/g, '');
        // Convert <https://...> autolinks
        s = s.replace(/<(https?:\/\/[^\s>]+)>/gi, '[$1]($1)');
        // Convert images (preserving asset: targets, embedding anything else)
        s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, target) => {
          if (target.startsWith('asset:') && assets.has(target.slice(6))) {
            return `![${alt}](${target})`;
          }
          const aid = registerExternalImageAsAsset(alt, target);
          return `![${alt}](asset:${aid})`;
        });
        // Strip link titles `[text](target "title")` and ensure relative links become text or scheme
        s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, lText, target) => {
          if (target.startsWith('#') || URL_SCHEME_RE.test(target)) {
            return `[${lText}](${target})`;
          }
          return `${lText} (${target})`;
        });
        // Convert GFM __bold__ and _italic_ -> **bold** / *italic* (leave identifiers with_underscores untouched)
        s = s.replace(/(^|[\s(>])__([^_\n]{1,500})__(?=$|[\s.,;:!?<)])/g, '$1**$2**');
        s = s.replace(/(^|[\s(>])_([^_\s][^_\n]{0,500})_(?=$|[\s.,;:!?<)])/g, '$1*$2*');
        // Remove ~~strikethrough~~ markers cleanly
        s = s.replace(/~~([^~\n]+)~~/g, '$1');

        for (const [tok, orig] of codeSpans.entries()) {
          s = s.split(tok).join(orig);
        }
        return s;
      };

      // Pre-scan internal #anchor targets so headings get explicit {#anchor}
      const neededAnchors = new Set();
      const anchorRe = /\[[^\]]+\]\(#([a-zA-Z0-9_-]+)\)/g;
      let am;
      while ((am = anchorRe.exec(lfSource)) !== null) {
        neededAnchors.add(am[1]);
      }

      const listMarkerStack = [];

      for (let i = 0; i < normalizedFenceLines.length; i++) {
        const line = normalizedFenceLines[i];
        const trimmed = line.trim();

        if (fencePlaceholders.has(trimmed)) {
          listMarkerStack.length = 0;
          outLines.push(trimmed);
          continue;
        }

        // Convert pagebreak HTML comments -> :: page-break
        if (/^<!--\s*(page[-_]?break|newpage)\s*-->$/i.test(trimmed)) {
          listMarkerStack.length = 0;
          outLines.push(':: page-break');
          continue;
        }

        // Strip standalone HTML-only comment lines
        if (/^<!--[\s\S]*-->$/.test(trimmed)) {
          continue;
        }

        // Convert GitHub Alerts: > [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]
        const mAlert = line.match(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
        if (mAlert) {
          listMarkerStack.length = 0;
          const kind = mAlert[1].toLowerCase();
          outLines.push(`::: ${kind}`);
          if (mAlert[2].trim()) outLines.push(transformInlinesToPmd(mAlert[2].trim()));
          while (i + 1 < normalizedFenceLines.length && /^>/.test(normalizedFenceLines[i + 1])) {
            i++;
            const inner = normalizedFenceLines[i].replace(/^>\s?/, '');
            outLines.push(transformInlinesToPmd(inner));
          }
          outLines.push(':::');
          continue;
        }

        // Convert HR variants (***, ___, ----) -> ---
        if (/^(?:\*\s*\*\s*\*+|_\s*_\s*_+|-{3,})$/.test(trimmed)) {
          listMarkerStack.length = 0;
          outLines.push('---');
          continue;
        }

        // Headings: ensure valid {#id} if referenced by internal links
        const mHead = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/);
        if (mHead) {
          listMarkerStack.length = 0;
          let hText = mHead[2].trim();
          let existingAttr = '';
          const braceIdx = hText.search(/(?:^|\s)\{/);
          if (braceIdx !== -1) {
            const actualBrace = hText[braceIdx] === '{' ? braceIdx : braceIdx + 1;
            const parsedAttr = parseAttributes(hText.slice(actualBrace).trim());
            if (parsedAttr.valid) {
              if (parsedAttr.id) usedHeadingIds.add(parsedAttr.id);
              existingAttr = ' ' + hText.slice(actualBrace).trim();
              hText = hText.slice(0, actualBrace).trim();
            }
          }
          const slug = hText
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s-]/gu, '')
            .trim()
            .replace(/\s+/g, '-');
          if (!existingAttr && slug && neededAnchors.has(slug) && !usedHeadingIds.has(slug)) {
            usedHeadingIds.add(slug);
            existingAttr = ` {#${slug}}`;
          }
          outLines.push(`${mHead[1]} ${transformInlinesToPmd(hText)}${existingAttr}`);
          continue;
        }

        const pushListLine = (rawIndent, markerText, width, bodyText) => {
          while (listMarkerStack.length > 0 && listMarkerStack[listMarkerStack.length - 1].rawIndent >= rawIndent) {
            listMarkerStack.pop();
          }
          const outIndent = listMarkerStack.reduce((sum, item) => sum + item.width, 0);
          listMarkerStack.push({ rawIndent, outIndent, width });
          outLines.push(`${' '.repeat(outIndent)}${markerText}${bodyText}`);
        };

        // Task list items -> - :check{name=task-N}
        const mTask = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
        if (mTask) {
          const isChecked = mTask[2].toLowerCase() === 'x';
          const taskName = `task-${taskCounter++}`;
          form.set(taskName, isChecked ? 'yes' : 'no');
          pushListLine(mTask[1].length, '- ', 2, `:check{name=${taskName}} ${transformInlinesToPmd(mTask[3])}`);
          continue;
        }

        // Unordered list items (* / + / -) -> -
        const mBul = line.match(/^(\s*)([-*+])\s+(.*)$/);
        if (mBul) {
          pushListLine(mBul[1].length, '- ', 2, transformInlinesToPmd(mBul[3]));
          continue;
        }

        // Ordered list items -> normalize indent
        const mOrd = line.match(/^(\s*)(\d{1,9})\.\s+(.*)$/);
        if (mOrd) {
          pushListLine(mOrd[1].length, `${mOrd[2]}. `, mOrd[2].length + 2, transformInlinesToPmd(mOrd[3]));
          continue;
        }

        // Normalize GFM pipe tables so rows start/end with `|` and match column count
        if (trimmed.includes('|') && i + 1 < normalizedFenceLines.length) {
          const nextTrim = normalizedFenceLines[i + 1].trim();
          const looksLikeTable = /^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(nextTrim);
          if (looksLikeTable) {
            listMarkerStack.length = 0;
            const normRow = (rLine) => {
              let t = rLine.trim();
              if (!t.startsWith('|')) t = '| ' + t;
              if (!t.endsWith('|')) t = t + ' |';
              return t;
            };
            const headerRow = splitPipeRow(normRow(line));
            const delimRow = splitPipeRow(normRow(nextTrim));
            if (headerRow && delimRow && isDelimiterRow(delimRow.cells)) {
              const colCnt = delimRow.cells.length;
              const fitCells = (cells) => {
                const copy = cells.slice(0, colCnt);
                while (copy.length < colCnt) copy.push('');
                return '| ' + copy.map(c => transformInlinesToPmd(c)).join(' | ') + ' |';
              };
              outLines.push(fitCells(headerRow.cells));
              outLines.push('|' + delimRow.cells.join('|') + '|');
              i += 1;
              while (i + 1 < normalizedFenceLines.length && normalizedFenceLines[i + 1].includes('|')) {
                const candidate = normalizedFenceLines[i + 1].trim();
                if (!candidate) break;
                const parsedData = splitPipeRow(normRow(candidate));
                if (!parsedData) break;
                i++;
                outLines.push(fitCells(parsedData.cells));
              }
              continue;
            }
          }
        }

        // Blank line
        if (trimmed === '') {
          outLines.push('');
          continue;
        }

        // Blockquotes >
        if (line.trimStart().startsWith('>')) {
          listMarkerStack.length = 0;
          const qText = line.trimStart().replace(/^>\s?/, '> ');
          outLines.push(transformInlinesToPmd(qText));
          continue;
        }

        // Normal paragraph line: strip disallowed leading indentation outside lists
        if (/^\s+/.test(line)) {
          if (listMarkerStack.length > 0 && outLines.length > 0 && outLines[outLines.length - 1] !== '') {
            const contIndent = listMarkerStack.reduce((sum, item) => sum + item.width, 0);
            outLines.push(' '.repeat(contIndent) + transformInlinesToPmd(trimmed));
          } else {
            listMarkerStack.length = 0;
            outLines.push(transformInlinesToPmd(trimmed));
          }
        } else {
          listMarkerStack.length = 0;
          outLines.push(transformInlinesToPmd(line));
        }
      }

      // Restore fenced code blocks
      let body = outLines.join('\n');
      for (const [tok, block] of fencePlaceholders.entries()) {
        body = body.split(tok).join(block);
      }

      // Build final PMD container & validate
      const doc = {
        isPmd: true,
        version: '0.1',
        metaEntries: this.syncMetaEntries(meta),
        meta,
        body,
        style: '',
        assets,
        assetList,
        layout: '',
        layoutValid: false,
        form,
        commentsText: '',
        comments: []
      };

      const text = this.serialize(doc);
      const reparsed = this.parse(text);
      const validation = this.validate(reparsed);
      return { doc: reparsed, text, validation, warnings };
    }
  }

  function expectedIndentMatch(listIndentStack, indentCount) {
    if (!listIndentStack.length) return false;
    return indentCount === listIndentStack.reduce((a, b) => a + b, 0);
  }

  /**
   * PMD Exporter Module
   */
  class PmdExporter {
    constructor(getMarkdown, getFileName, getPreviewElement, getPmdState, onStatus) {
      this.getMarkdown = getMarkdown;
      this.getFileName = getFileName;
      this.getPreviewElement = getPreviewElement;
      this.getPmdState = getPmdState;
      this.onStatus = onStatus;
    }

    getPmdFileName() {
      const name = this.getFileName ? this.getFileName() : 'document';
      const baseName = name.replace(/\.(md|markdown|pmd|txt|docx|pdf)$/i, '');
      return `${baseName || 'document'}.pmd`;
    }

    exportPmd() {
      const markdown = this.getMarkdown ? this.getMarkdown() : '';
      const fileName = this.getPmdFileName();
      const previewEl = this.getPreviewElement ? this.getPreviewElement() : null;
      const pmdState = this.getPmdState ? this.getPmdState() : null;

      try {
        const result = PmdEngine.convertGfmToPmd(markdown, {
          fileName,
          previewElement: previewEl,
          existingPmdState: pmdState
        });

        const blob = new Blob([result.text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          if (a.parentNode) a.parentNode.removeChild(a);
          URL.revokeObjectURL(url);
        }, 45000);

        if (this.onStatus) {
          if (!result.validation.valid) {
            this.onStatus(`Exported "${fileName}" (${result.validation.errors.length} validation warning(s))`, 'info');
          } else if (result.warnings.length > 0) {
            this.onStatus(`Exported "${fileName}" (${result.warnings.length} external image placeholder(s))`, 'info');
          } else {
            this.onStatus(`Exported Portable Markdown: "${fileName}"`, 'success');
          }
        }
        return result;
      } catch (err) {
        console.error('PMD export failed:', err);
        if (this.onStatus) this.onStatus('PMD export failed: ' + err.message, 'error');
        return null;
      }
    }
  }

  globalScope.PmdEngine = PmdEngine;
  globalScope.PmdExporter = PmdExporter;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { PmdEngine, PmdExporter };
  }
})(typeof window !== 'undefined' ? window : globalThis);

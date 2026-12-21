/**
 * Markdown Renderer Module
 * Uses marked.js and highlight.js with custom renderers for:
 * - Code syntax highlighting with copy buttons
 * - GitHub-style Alert/Callout blocks ([!NOTE], [!TIP], etc.)
 * - Interactive task list checkboxes
 * - GFM tables and formatting
 */

(function() {
  'use strict';

  // SVG Icons for Alerts
  const ALERT_ICONS = {
    note: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>',
    tip: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-.742.855H6.25a.75.75 0 0 1 0-1.5h.352a4.99 4.99 0 0 0-.462-.977c-.24-.345-.519-.675-.765-.966l-.213-.253C4.476 6.444 3.75 5.568 3.75 5.25c0-2.899 2.2-5.25 5.25-5.25s5.25 2.351 5.25 5.25c0 .318-.726 1.194-1.411 2.012l-.213.253c-.246.291-.525.621-.765.966a4.99 4.99 0 0 0-.462.977h.352a.75.75 0 0 1 0 1.5h-1.5a.75.75 0 0 1-.742-.855c.084-.594.337-1.079.621-1.49.203-.292.45-.584.673-.848l.214-.253c.56-.679.984-1.32.984-2.304 0-2.06-1.637-3.75-4-3.75Zm-1.75 11.25a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1-.75-.75Zm1 2.25a.75.75 0 0 1 .75-.75h.5a.75.75 0 0 1 0 1.5h-.5a.75.75 0 0 1-.75-.75Z"/></svg>',
    important: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H9.06l-2.573 2.573A1.458 1.458 0 0 1 4 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2.5a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm6.25 2.5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5a.75.75 0 0 1 .75-.75Zm0 7a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>',
    warning: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"/></svg>',
    caution: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.47.04A1.75 1.75 0 0 1 5.707 0h4.586c.464 0 .909.184 1.237.513l4.956 4.956c.33.328.514.773.514 1.237v4.586a1.75 1.75 0 0 1-.514 1.237l-4.956 4.956c-.328.33-.773.514-1.237.514H5.707a1.75 1.75 0 0 1-1.237-.514L.513 12.53A1.75 1.75 0 0 1 0 11.293V6.707c0-.464.184-.909.513-1.237Zm1.237 1.46a.25.25 0 0 0-.177.073L1.574 5.53a.25.25 0 0 0-.074.177v4.586c0 .066.026.13.074.177l3.956 3.956a.25.25 0 0 0 .177.074h4.586a.25.25 0 0 0 .177-.074l3.956-3.956a.25.25 0 0 0 .074-.177V5.707a.25.25 0 0 0-.074-.177L10.47 1.573a.25.25 0 0 0-.177-.073ZM8 4.25a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0V5a.75.75 0 0 1 .75-.75Zm0 7a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>'
  };

  // Copy icon for code blocks
  const COPY_ICON = '<svg viewBox="0 0 16 16"><path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/></svg>';
  const CHECK_ICON = '<svg viewBox="0 0 16 16"><path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"/></svg>';

  let currentTaskIndex = 0;

  class MarkdownRenderer {
    constructor() {
      this.lastPmdMeta = null;
      this.initMarked();
    }

    initMarked() {
      const self = this;

      marked.use({
        gfm: true,
        breaks: true,
        pedantic: false,
        renderer: {
          // Custom code block renderer with highlight.js & copy button
          code(token) {
            const rawCode = token.text || '';
            const lang = (token.lang || '').trim();
            let highlighted = '';

            if (window.hljs) {
              if (lang && window.hljs.getLanguage(lang)) {
                try {
                  highlighted = window.hljs.highlight(rawCode, { language: lang, ignoreIllegals: true }).value;
                } catch (e) {
                  highlighted = self.escapeHtml(rawCode);
                }
              } else {
                try {
                  highlighted = window.hljs.highlightAuto(rawCode).value;
                } catch (e) {
                  highlighted = self.escapeHtml(rawCode);
                }
              }
            } else {
              highlighted = self.escapeHtml(rawCode);
            }

            const displayLang = lang || 'text';
            return `<div class="code-block-wrapper">
              <div class="code-block-header">
                <span>${displayLang}</span>
                <button class="copy-code-btn" type="button" aria-label="Copy code to clipboard">
                  ${COPY_ICON}
                  <span>Copy</span>
                </button>
              </div>
              <pre><code class="hljs ${lang ? 'language-' + lang : ''}">${highlighted}</code></pre>
            </div>`;
          },

          // Custom blockquote renderer supporting GitHub-style Alerts
          blockquote(token) {
            const text = token.text || '';
            const match = text.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);

            if (match) {
              const type = match[1].toLowerCase();
              const iconSvg = ALERT_ICONS[type] || ALERT_ICONS.note;
              
              // Remove the alert tag and parse the remaining markdown
              const bodyMarkdown = text.replace(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i, '');
              const parsedBody = marked.parse(bodyMarkdown);

              return `<div class="markdown-alert markdown-alert-${type}">
                <div class="markdown-alert-title">
                  ${iconSvg}
                  <span>${match[1]}</span>
                </div>
                <div class="markdown-alert-content">${parsedBody}</div>
              </div>`;
            }

            return `<blockquote>${this.parser.parse(token.tokens)}</blockquote>`;
          },

          // Custom list item renderer supporting task list checkboxes
          listitem(token) {
            if (token.task) {
              const taskIdx = currentTaskIndex++;
              const isChecked = Boolean(token.checked);
              // Render inner content without double-checkbox
              let content = this.parser.parse(token.tokens);
              // Clean any default checkbox input marked might generate
              content = content.replace(/<input[^>]*type="checkbox"[^>]*>/i, '').trim();

              return `<li class="task-list-item">
                <input type="checkbox" class="task-list-item-checkbox" data-task-index="${taskIdx}" ${isChecked ? 'checked' : ''} aria-label="Task checkbox">
                <span class="task-content">${content}</span>
              </li>`;
            }

            return `<li>${this.parser.parse(token.tokens)}</li>`;
          },

          // Custom link renderer with rel="noopener noreferrer" & URI sanitization
          link(token) {
            let href = (token.href || '#').trim();
            const title = token.title ? ` title="${self.escapeHtml(token.title)}"` : '';
            const text = this.parser.parseInline(token.tokens);

            // Security: block dangerous pseudo-protocols (javascript:, vbscript:, data:)
            const cleanHref = href.replace(/[\x00-\x1f\x7f-\x9f\s]/g, '').toLowerCase();
            if (cleanHref.startsWith('javascript:') || cleanHref.startsWith('vbscript:') || cleanHref.startsWith('data:')) {
              href = '#';
            }

            const isExternal = /^https?:\/\//i.test(href);
            const target = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
            return `<a href="${self.escapeHtml(href)}"${title}${target}>${text}</a>`;
          }
        }
      });
    }

    escapeHtml(text) {
      return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    applyPmdStyle(cssText) {
      let styleEl = document.head.querySelector('#pmd-document-style');
      if (!cssText || !cssText.trim()) {
        if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
        return;
      }
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'pmd-document-style';
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = cssText;
    }

    /**
     * Parse markdown (GFM or PMD 0.1) to safe HTML string
     * @param {string} markdown
     * @param {Object|null} pmdContext
     * @returns {string} HTML string
     */
    render(markdown, pmdContext = null) {
      currentTaskIndex = 0;
      const isRawPmd = Boolean(window.PmdEngine && window.PmdEngine.isPmd(markdown));
      const isPmd = Boolean(window.PmdEngine && ((pmdContext && pmdContext.isPmd) || isRawPmd));

      if (!isPmd && (!markdown || !markdown.trim())) {
        this.applyPmdStyle('');
        this.lastPmdMeta = null;
        return '<p class="preview-placeholder">No content to preview yet. Start typing in the editor on the left.</p>';
      }

      try {
        let rawHtml = '';
        if (isPmd) {
          const doc = isRawPmd && (!pmdContext || !pmdContext.isPmd)
            ? window.PmdEngine.parse(markdown)
            : {
                ...pmdContext,
                body: String(markdown || '').replace(/\r\n?/g, '\n')
              };
          const bodyHtml = window.PmdEngine.renderBody(doc, marked);
          const commentsHtml = window.PmdEngine.renderComments(doc, marked);
          rawHtml = bodyHtml + (commentsHtml ? '\n' + commentsHtml : '');

          const scopedCss = window.PmdEngine.buildScopedStyleCss(doc.style, doc.assets);
          this.applyPmdStyle(scopedCss);
          this.lastPmdMeta = { isPmd: true, hasStyle: Boolean(scopedCss), doc };
        } else {
          this.applyPmdStyle('');
          this.lastPmdMeta = null;
          // Pre-process manual page breaks: <!-- pagebreak -->, <!-- page-break -->, <!-- newpage -->
          const processedMarkdown = markdown.replace(/<!--\s*(page[-_]?break|newpage)\s*-->/gi, '<div class="html2pdf__page-break page-break" aria-hidden="true"></div>');
          rawHtml = marked.parse(processedMarkdown);
        }

        // Sanitize with DOMPurify to eliminate Client-Side XSS
        if (window.DOMPurify) {
          return window.DOMPurify.sanitize(rawHtml, {
            ADD_TAGS: ['input', 'button', 'svg', 'path', 'figure', 'figcaption', 'mark', 'caption', 'section'],
            ADD_ATTR: [
              'data-task-index', 'data-pmd-field', 'data-pmd-check', 'data-pmd-choice',
              'data-pmd-page-of', 'data-pmd-directive', 'data-pmd-inline', 'data-raw-value',
              'data-pmd-line', 'data-pmd-id', 'colspan', 'rowspan', 'lang', 'dir', 'name', 'value',
              'type', 'checked', 'placeholder', 'target', 'rel', 'aria-label', 'aria-hidden'
            ],
            FORBID_TAGS: ['form', 'style', 'iframe', 'object', 'embed', 'base', 'meta', 'link', 'script'],
            FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
            USE_PROFILES: { html: true, svg: true }
          });
        }

        return rawHtml;
      } catch (err) {
        console.error('Error rendering markdown:', err);
        return `<div class="error-banner">Rendering error: ${this.escapeHtml(err.message)}</div>`;
      }
    }

    /**
     * Attach interactive handlers (copy buttons, task checkboxes, PMD form fields, internal links)
     * @param {HTMLElement} container
     * @param {Function} onTaskToggle - (taskIndex, newChecked) => void
     * @param {Function} [onPmdFormChange] - (fieldName, newValue) => void
     */
    attachInteractivity(container, onTaskToggle, onPmdFormChange) {
      // 1. Copy code buttons
      container.querySelectorAll('.copy-code-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const wrapper = btn.closest('.code-block-wrapper');
          if (!wrapper) return;
          const codeEl = wrapper.querySelector('code');
          if (!codeEl) return;

          const textToCopy = codeEl.innerText;
          navigator.clipboard.writeText(textToCopy).then(() => {
            btn.innerHTML = `${CHECK_ICON}<span>Copied!</span>`;
            btn.classList.add('copied');
            setTimeout(() => {
              btn.innerHTML = `${COPY_ICON}<span>Copy</span>`;
              btn.classList.remove('copied');
            }, 2000);
          }).catch(err => {
            console.error('Could not copy code:', err);
          });
        });
      });

      // 2. Interactive task list checkboxes (GFM)
      if (typeof onTaskToggle === 'function') {
        container.querySelectorAll('.task-list-item-checkbox').forEach(chk => {
          chk.addEventListener('change', () => {
            const index = parseInt(chk.getAttribute('data-task-index'), 10);
            onTaskToggle(index, chk.checked);
          });
        });
      }

      // 3. Interactive PMD form fields (:field, :check, :choice)
      if (typeof onPmdFormChange === 'function') {
        container.querySelectorAll('.pmd-field').forEach(inputEl => {
          inputEl.addEventListener('input', () => {
            const name = inputEl.getAttribute('data-pmd-field');
            inputEl.setAttribute('value', inputEl.value);
            if (name) onPmdFormChange(name, inputEl.value);
          });
        });

        container.querySelectorAll('.pmd-check').forEach(chkEl => {
          chkEl.addEventListener('change', () => {
            const name = chkEl.getAttribute('data-pmd-check');
            if (chkEl.checked) chkEl.setAttribute('checked', '');
            else chkEl.removeAttribute('checked');
            if (name) onPmdFormChange(name, chkEl.checked ? 'yes' : 'no');
          });
        });

        container.querySelectorAll('.pmd-choice').forEach(radioEl => {
          radioEl.addEventListener('change', () => {
            const name = radioEl.getAttribute('data-pmd-choice');
            if (!name || !radioEl.checked) return;
            container.querySelectorAll('.pmd-choice').forEach(peer => {
              if (peer.getAttribute('data-pmd-choice') !== name) return;
              if (peer === radioEl) peer.setAttribute('checked', '');
              else peer.removeAttribute('checked');
            });
            onPmdFormChange(name, radioEl.value);
          });
        });
      }

      // 4. Internal #id anchor links inside preview pane (no selector interpolation)
      container.querySelectorAll('a[href^="#"]').forEach(link => {
        link.addEventListener('click', (e) => {
          const href = link.getAttribute('href');
          if (!href || href === '#') return;
          const rawTargetId = href.slice(1);
          const unprefixedId = rawTargetId.startsWith('pmd-id-') ? rawTargetId.slice(7) : rawTargetId;
          let target = null;
          container.querySelectorAll('[id], [data-pmd-id]').forEach(el => {
            if (target) return;
            const elId = el.getAttribute('id');
            const pmdId = el.getAttribute('data-pmd-id');
            if (elId === rawTargetId || elId === `pmd-id-${unprefixedId}` || pmdId === unprefixedId) {
              target = el;
            }
          });
          if (target) {
            e.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });
    }
  }

  window.MarkdownRenderer = MarkdownRenderer;
})();

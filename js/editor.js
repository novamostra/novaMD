/**
 * Editor Enhancements Module
 * Handles:
 * - Line numbers gutter & synchronized scrolling
 * - Smart Tab / Shift-Tab indentation
 * - Auto-indent & list continuation on Enter
 * - Auto-closing brackets & markdown wrappers
 * - Selection formatting actions (Bold, Italic, Headings, Code, Lists, etc.)
 * - Word count, character count, cursor position stats
 */

(function() {
  'use strict';

  class MarkdownEditor {
    /**
     * @param {HTMLTextAreaElement} textarea
     * @param {HTMLElement} gutter
     * @param {Function} onChange - called on content change
     * @param {Function} onCursorChange - called on selection/cursor change
     */
    constructor(textarea, gutter, onChange, onCursorChange) {
      this.textarea = textarea;
      this.gutter = gutter;
      this.onChange = onChange;
      this.onCursorChange = onCursorChange;

      this.initEvents();
      this.updateLineNumbers();
    }

    initEvents() {
      // Input event for line numbers & content
      this.textarea.addEventListener('input', () => {
        this.updateLineNumbers();
        if (this.onChange) this.onChange(this.textarea.value);
      });

      // Scroll synchronization for line numbers gutter
      this.textarea.addEventListener('scroll', () => {
        if (this.gutter) {
          this.gutter.scrollTop = this.textarea.scrollTop;
        }
      });

      // Selection & cursor movements
      const triggerCursor = () => {
        if (this.onCursorChange) this.onCursorChange(this.getStats());
      };
      this.textarea.addEventListener('keyup', triggerCursor);
      this.textarea.addEventListener('click', triggerCursor);
      this.textarea.addEventListener('select', triggerCursor);

      // Keydown handlers for Tab, Enter, Auto-pair
      this.textarea.addEventListener('keydown', (e) => this.handleKeyDown(e));
    }

    /**
     * Update line numbers gutter content
     */
    updateLineNumbers() {
      if (!this.gutter) return;
      const text = this.textarea.value;
      const lineCount = text.split('\n').length;

      let numbersHtml = '';
      for (let i = 1; i <= lineCount; i++) {
        numbersHtml += `<div>${i}</div>`;
      }
      this.gutter.innerHTML = numbersHtml;
      this.gutter.scrollTop = this.textarea.scrollTop;
    }

    /**
     * Handle keydown events (Tab, Enter, Backspace, Auto-close)
     * @param {KeyboardEvent} e
     */
    handleKeyDown(e) {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const value = textarea.value;

      // 1. TAB & SHIFT+TAB INDENTATION
      if (e.key === 'Tab') {
        e.preventDefault();
        const tabString = '  '; // 2 spaces

        if (start !== end) {
          // Multi-line selection indent/unindent
          const beforeSelection = value.substring(0, start);
          const selection = value.substring(start, end);
          const afterSelection = value.substring(end);

          const lineStartIndex = beforeSelection.lastIndexOf('\n') + 1;
          const fullSelection = value.substring(lineStartIndex, end);
          const lines = fullSelection.split('\n');

          let modifiedLines;
          let lengthDiff = 0;

          if (e.shiftKey) {
            // Unindent
            modifiedLines = lines.map(line => {
              if (line.startsWith('  ')) {
                lengthDiff -= 2;
                return line.substring(2);
              } else if (line.startsWith(' ')) {
                lengthDiff -= 1;
                return line.substring(1);
              } else if (line.startsWith('\t')) {
                lengthDiff -= 1;
                return line.substring(1);
              }
              return line;
            });
          } else {
            // Indent
            modifiedLines = lines.map(line => {
              lengthDiff += tabString.length;
              return tabString + line;
            });
          }

          const replacement = modifiedLines.join('\n');
          this.executeReplacement(lineStartIndex, end, replacement, start, end + lengthDiff);
        } else {
          if (e.shiftKey) {
            // Shift+Tab without selection
            const lineStart = value.lastIndexOf('\n', start - 1) + 1;
            const currentLineBeforeCursor = value.substring(lineStart, start);
            if (currentLineBeforeCursor.endsWith('  ')) {
              this.executeReplacement(start - 2, start, '', start - 2, start - 2);
            } else if (currentLineBeforeCursor.endsWith(' ') || currentLineBeforeCursor.endsWith('\t')) {
              this.executeReplacement(start - 1, start, '', start - 1, start - 1);
            }
          } else {
            // Tab without selection -> insert 2 spaces
            this.executeReplacement(start, end, tabString, start + tabString.length, start + tabString.length);
          }
        }
        return;
      }

      // 2. ENTER AUTO-CONTINUE LISTS & INDENTATION
      if (e.key === 'Enter') {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const currentLine = value.substring(lineStart, start);

        // Check patterns:
        // Task list: "- [ ] " or "- [x] "
        const taskMatch = currentLine.match(/^(\s*)-\s\[([ xX])\]\s(.*)$/);
        if (taskMatch) {
          e.preventDefault();
          if (taskMatch[3].trim() === '') {
            // Empty task item: cancel list
            this.executeReplacement(lineStart, start, '', lineStart, lineStart);
          } else {
            const prefix = `${taskMatch[1]}- [ ] `;
            this.executeReplacement(start, end, '\n' + prefix, start + prefix.length + 1, start + prefix.length + 1);
          }
          return;
        }

        // Bullet list: "- " or "* "
        const bulletMatch = currentLine.match(/^(\s*)([-*+])\s(.*)$/);
        if (bulletMatch) {
          e.preventDefault();
          if (bulletMatch[3].trim() === '') {
            // Empty bullet item: cancel list
            this.executeReplacement(lineStart, start, '', lineStart, lineStart);
          } else {
            const prefix = `${bulletMatch[1]}${bulletMatch[2]} `;
            this.executeReplacement(start, end, '\n' + prefix, start + prefix.length + 1, start + prefix.length + 1);
          }
          return;
        }

        // Numbered list: "1. ", "2. "
        const numberMatch = currentLine.match(/^(\s*)(\d+)\.\s(.*)$/);
        if (numberMatch) {
          e.preventDefault();
          if (numberMatch[3].trim() === '') {
            // Empty numbered item: cancel list
            this.executeReplacement(lineStart, start, '', lineStart, lineStart);
          } else {
            const nextNum = parseInt(numberMatch[2], 10) + 1;
            const prefix = `${numberMatch[1]}${nextNum}. `;
            this.executeReplacement(start, end, '\n' + prefix, start + prefix.length + 1, start + prefix.length + 1);
          }
          return;
        }

        // Blockquote: "> "
        const quoteMatch = currentLine.match(/^(\s*>\s?)(.*)$/);
        if (quoteMatch) {
          e.preventDefault();
          if (quoteMatch[2].trim() === '') {
            this.executeReplacement(lineStart, start, '', lineStart, lineStart);
          } else {
            const prefix = quoteMatch[1];
            this.executeReplacement(start, end, '\n' + prefix, start + prefix.length + 1, start + prefix.length + 1);
          }
          return;
        }

        // Standard indentation carry-over
        const indentMatch = currentLine.match(/^(\s+)/);
        if (indentMatch) {
          e.preventDefault();
          const indent = indentMatch[1];
          this.executeReplacement(start, end, '\n' + indent, start + indent.length + 1, start + indent.length + 1);
          return;
        }
      }

      // 3. AUTO-PAIRING BRACKETS & QUOTES
      const pairs = {
        '(': ')',
        '[': ']',
        '{': '}',
        '"': '"',
        "'": "'",
        '`': '`'
      };

      if (pairs[e.key]) {
        const openChar = e.key;
        const closeChar = pairs[openChar];

        if (start !== end) {
          // Wrap selected text
          e.preventDefault();
          const selectedText = value.substring(start, end);
          const wrapped = `${openChar}${selectedText}${closeChar}`;
          this.executeReplacement(start, end, wrapped, start + 1, end + 1);
          return;
        } else if (openChar === closeChar && value[start] === closeChar) {
          // Step over closing quote
          e.preventDefault();
          textarea.setSelectionRange(start + 1, start + 1);
          return;
        } else {
          // Insert pair
          e.preventDefault();
          this.executeReplacement(start, end, `${openChar}${closeChar}`, start + 1, start + 1);
          return;
        }
      }

      // Step over closing bracket if typed
      if (['}', ']', ')'].includes(e.key) && start === end && value[start] === e.key) {
        e.preventDefault();
        textarea.setSelectionRange(start + 1, start + 1);
        return;
      }

      // Backspace deleting empty pair
      if (e.key === 'Backspace' && start === end && start > 0) {
        const prev = value[start - 1];
        const next = value[start];
        if (pairs[prev] && pairs[prev] === next) {
          e.preventDefault();
          this.executeReplacement(start - 1, start + 1, '', start - 1, start - 1);
          return;
        }
      }
    }

    /**
     * Replace text in textarea with native undo history support
     */
    executeReplacement(start, end, replacement, selectionStart, selectionEnd) {
      const textarea = this.textarea;
      textarea.focus();
      textarea.setSelectionRange(start, end);

      // Prefer document.execCommand('insertText') to preserve native Undo/Redo stack
      let success = false;
      try {
        success = document.execCommand('insertText', false, replacement);
      } catch (err) {
        success = false;
      }

      if (!success) {
        const val = textarea.value;
        textarea.value = val.substring(0, start) + replacement + val.substring(end);
      }

      const finalStart = selectionStart !== undefined ? selectionStart : start + replacement.length;
      const finalEnd = selectionEnd !== undefined ? selectionEnd : finalStart;
      textarea.setSelectionRange(finalStart, finalEnd);

      this.updateLineNumbers();
      if (this.onChange) this.onChange(textarea.value);
      if (this.onCursorChange) this.onCursorChange(this.getStats());
    }

    /**
     * Wrap selection or insert default text (for Bold, Italic, Code, Strikethrough)
     */
    wrapSelection(prefix, suffix = prefix, defaultPlaceholder = 'text') {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const value = textarea.value;
      const selectedText = value.substring(start, end);

      if (selectedText.length > 0) {
        // Check if already wrapped -> unwrap
        const before = value.substring(start - prefix.length, start);
        const after = value.substring(end, end + suffix.length);
        if (before === prefix && after === suffix) {
          this.executeReplacement(start - prefix.length, end + suffix.length, selectedText, start - prefix.length, end - prefix.length);
          return;
        }
        const wrapped = `${prefix}${selectedText}${suffix}`;
        this.executeReplacement(start, end, wrapped, start + prefix.length, end + prefix.length);
      } else {
        const inserted = `${prefix}${defaultPlaceholder}${suffix}`;
        this.executeReplacement(start, end, inserted, start + prefix.length, start + prefix.length + defaultPlaceholder.length);
      }
    }

    /**
     * Add line prefix (e.g. #, ##, >, -, 1.)
     */
    insertLinePrefix(prefix) {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const value = textarea.value;

      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const lineEnd = value.indexOf('\n', end);
      const currentEnd = lineEnd === -1 ? value.length : lineEnd;
      const selectedLines = value.substring(lineStart, currentEnd).split('\n');

      const newLines = selectedLines.map(line => {
        // If line already starts with prefix, remove it
        if (line.startsWith(prefix)) {
          return line.substring(prefix.length);
        }
        return prefix + line;
      });

      const replacement = newLines.join('\n');
      this.executeReplacement(lineStart, currentEnd, replacement, lineStart + prefix.length, lineStart + replacement.length);
    }

    /**
     * Insert link markdown: [text](url)
     */
    insertLink(defaultText = 'link text', defaultUrl = 'https://example.com') {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selectedText = textarea.value.substring(start, end) || defaultText;
      const formatted = `[${selectedText}](${defaultUrl})`;

      this.executeReplacement(start, end, formatted, start + selectedText.length + 3, start + formatted.length - 1);
    }

    /**
     * Insert image markdown: ![alt](url)
     */
    insertImage(defaultAlt = 'image description', defaultUrl = 'https://example.com/image.png') {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selectedText = textarea.value.substring(start, end) || defaultAlt;
      const formatted = `![${selectedText}](${defaultUrl})`;

      this.executeReplacement(start, end, formatted, start + selectedText.length + 4, start + formatted.length - 1);
    }

    /**
     * Insert markdown table
     */
    insertTable(rows = 3, cols = 3) {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;

      let tableMd = '\n';
      // Headers
      tableMd += '| ' + Array.from({ length: cols }, (_, i) => `Header ${i + 1}`).join(' | ') + ' |\n';
      // Separator
      tableMd += '| ' + Array.from({ length: cols }, () => '---').join(' | ') + ' |\n';
      // Rows
      for (let r = 0; r < rows; r++) {
        tableMd += '| ' + Array.from({ length: cols }, (_, c) => `Cell ${r + 1},${c + 1}`).join(' | ') + ' |\n';
      }
      tableMd += '\n';

      this.executeReplacement(start, end, tableMd, start + tableMd.length, start + tableMd.length);
    }

    /**
     * Insert code block
     */
    insertCodeBlock(language = 'javascript') {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selected = textarea.value.substring(start, end);

      const codeBlock = `\n\`\`\`${language}\n${selected || '// Write your code here'}\n\`\`\`\n`;
      this.executeReplacement(start, end, codeBlock, start + 4 + language.length, start + 4 + language.length + (selected ? selected.length : 24));
    }

    /**
     * Insert manual page break marker for PDF export
     */
    insertPageBreak() {
      const textarea = this.textarea;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const pageBreakMd = '\n\n<!-- pagebreak -->\n\n';
      this.executeReplacement(start, end, pageBreakMd, start + pageBreakMd.length, start + pageBreakMd.length);
    }

    /**
     * Toggle the n-th task checkbox in the markdown source
     */
    toggleTaskCheckbox(targetIndex, newChecked) {
      const text = this.textarea.value;
      const taskRegex = /(-\s\[)([ xX])(\]\s)/g;
      let currentIndex = 0;
      let match;

      while ((match = taskRegex.exec(text)) !== null) {
        if (currentIndex === targetIndex) {
          const charToReplace = newChecked ? 'x' : ' ';
          const replaceStart = match.index + match[1].length;
          const replaceEnd = replaceStart + 1;
          this.executeReplacement(replaceStart, replaceEnd, charToReplace);
          return;
        }
        currentIndex++;
      }
    }

    /**
     * Calculate document and cursor metrics
     */
    getStats() {
      const val = this.textarea.value;
      const start = this.textarea.selectionStart;
      const end = this.textarea.selectionEnd;

      // Cursor position (Ln, Col)
      const textBeforeCursor = val.substring(0, start);
      const lines = textBeforeCursor.split('\n');
      const lineNum = lines.length;
      const colNum = lines[lines.length - 1].length + 1;

      // Selection length
      const selectionLength = Math.abs(end - start);

      // Words & characters
      const trimmed = val.trim();
      const words = trimmed ? (trimmed.match(/\S+/g) || []).length : 0;
      const chars = val.length;

      // Reading time (average 200 words/min)
      const readingMinutes = Math.ceil(words / 200);

      return {
        line: lineNum,
        col: colNum,
        selectionLength,
        words,
        chars,
        readingTime: words === 0 ? '< 1 min' : `${readingMinutes} min read`
      };
    }

    setValue(text) {
      this.textarea.value = text;
      this.updateLineNumbers();
      if (this.onChange) this.onChange(text);
      if (this.onCursorChange) this.onCursorChange(this.getStats());
    }

    getValue() {
      return this.textarea.value;
    }
  }

  window.MarkdownEditor = MarkdownEditor;
})();

/**
 * PDF Exporter Module
 * Provides two high-quality export methods:
 * 1. Direct Client-side PDF Generation (html2pdf.js)
 * 2. Native Browser Print to PDF (window.print() with @media print CSS)
 */

(function() {
  'use strict';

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
      const baseName = name.replace(/\.(md|markdown|txt)$/i, '');
      return `${baseName || 'document'}.pdf`;
    }

    /**
     * Method 1: Direct PDF generation via html2pdf.js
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

      try {
        // Create an isolated clone container styled specifically for standard PDF margins
        const sourceElement = this.previewElement;
        const container = document.createElement('div');
        container.className = 'markdown-body print-export-canvas';
        container.style.cssText = `
          background-color: #ffffff !important;
          color: #111111 !important;
          padding: 0 !important;
          margin: 0 !important;
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
          font-size: 13px !important;
          line-height: 1.6 !important;
          word-wrap: break-word !important;
          overflow-wrap: break-word !important;
        `;
        container.innerHTML = sourceElement.innerHTML;

        // Strip non-printable UI buttons like copy buttons
        container.querySelectorAll('.copy-code-btn').forEach(el => el.remove());

        // Ensure all inline code elements are atomic inline-blocks to prevent html2canvas multi-line bounding box bug
        container.querySelectorAll('code').forEach(el => {
          if (!el.closest('pre')) {
            el.style.display = 'inline-block';
            el.style.whiteSpace = 'nowrap';
            el.style.maxWidth = '100%';
            el.style.verticalAlign = 'baseline';
          }
        });

        // Harden task list items for html2canvas rendering to prevent flex wrapping & stray bullets
        container.querySelectorAll('.task-list-item').forEach(li => {
          li.style.listStyle = 'none';
          li.style.listStyleType = 'none';
          li.style.display = 'block';
          li.style.position = 'relative';
          li.style.paddingLeft = '24px';
          li.style.breakInside = 'avoid';
          li.style.pageBreakInside = 'avoid';
          const checkbox = li.querySelector('.task-list-item-checkbox');
          if (checkbox) {
            checkbox.style.position = 'absolute';
            checkbox.style.left = '0';
            checkbox.style.top = '2px';
            checkbox.style.margin = '0';
          }
        });

        // Ensure all content block elements explicitly avoid breaks across pages
        container.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, tr, blockquote, pre, .code-block-wrapper, .markdown-alert, table, img, figure, hr').forEach(el => {
          el.style.breakInside = 'avoid';
          el.style.pageBreakInside = 'avoid';
        });

        // Configure html2pdf options for standard A4 page with proper margins
        const opt = {
          margin: [15, 15, 15, 15], // 15mm margins on all sides
          filename: pdfFileName,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            logging: false,
            letterRendering: true,
            scrollX: 0,
            scrollY: 0,
            backgroundColor: '#ffffff'
          },
          jsPDF: {
            unit: 'mm',
            format: 'a4',
            orientation: 'portrait'
          },
          pagebreak: {
            mode: ['css', 'legacy'],
            avoid: [
              'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
              'p',
              'li',
              'tr',
              'blockquote',
              'pre',
              'table',
              '.code-block-wrapper',
              '.markdown-alert',
              'img',
              'figure',
              'hr',
              '.task-list-item'
            ]
          }
        };

        await window.html2pdf().set(opt).from(container).save();

        if (this.onStatus) {
          this.onStatus(`PDF exported: "${pdfFileName}"`, 'success');
        }
      } catch (err) {
        console.error('PDF generation error:', err);
        if (this.onStatus) {
          this.onStatus('Failed to generate PDF. Falling back to browser print.', 'error');
        }
        // Fallback to print
        this.exportNativePrint();
      } finally {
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

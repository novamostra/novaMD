# novaMD — Split-Screen Editor & PDF Exporter

A modern, responsive, split-screen Markdown editor built with **pure vanilla HTML5, CSS3, and JavaScript**. Designed from the ground up to be **100% self-contained and offline** with zero external network requests or CDN dependencies.

![novaMD](vendor/screenshot.png) *(or open `index.html` directly in your browser)*

---

## 🌟 Features

### 🖥️ Split-Screen Interface
- **Side-by-side editing**: Live Markdown on the left, instant rendered preview on the right.
- **Interactive Resizer**: Drag the divider to customize the pane width, or double-click to reset to an exact 50/50 split.
- **View Switchers**: Toggle instantly between **Split View**, **Editor Only**, and **Preview Only**.
- **Synchronized Scrolling**: Smoothly mirrors your scroll position between editor and preview with an on/off toggle.

### 📝 Rich Markdown Editing
- **Line Numbers Gutter**: Tracks lines accurately and scrolls in lockstep with the text editor.
- **Smart Indentation**:
  - `Tab` inserts 2 spaces (or indents selected lines).
  - `Shift+Tab` unindents selected lines or cursor position.
- **Auto-List & Indent Continuation**: Pressing `Enter` automatically carries over bullet lists (`- `, `* `), numbered lists (`1. `, `2. `), task lists (`- [ ] `), blockquotes (`> `), and spaces.
- **Auto-Close Brackets & Quotes**: Auto-pairs `()`, `[]`, `{}`, `""`, `''`, `` ` `` and wraps selections cleanly.
- **Interactive Task Lists**: Checkboxes in the rendered preview pane can be toggled directly with your mouse, automatically updating the source Markdown (`- [ ]` ↔ `- [x]`).
- **Comprehensive Formatting Toolbar**: One-click formatting for Bold, Italic, Strikethrough, Headings (H1/H2/H3), Code, Code Blocks, Quotes, Bullet/Numbered/Task Lists, Links, Images, Tables, and Horizontal Rules.

### 💾 File Save & Load (100% Local & Private)
- **Native File System Access API**:
  - **Open**: Directly open `.md`, `.markdown`, and `.txt` files from your computer.
  - **Save** (`Ctrl+S`): Writes directly back to the opened file without annoying download popups.
  - **Save As** (`Ctrl+Shift+S`): Pick a new name or location on disk.
- **Universal Fallbacks**: Uses hidden file input reading and Blob downloads on browsers without File System Access API support.
- **Drag & Drop**: Drop any `.md` file onto the window to open it immediately.
- **Autosave to LocalStorage**: Your current draft is automatically saved to browser storage, preventing data loss on accidental reloads or closures.
- **Dirty State Tracking**: An indicator dot shows when changes have not yet been saved to disk, with `beforeunload` confirmation warnings.

### 📄 Dual PDF Export & Page Break Controls
1. **Direct PDF Download**:
   - Single-click PDF generation using the locally bundled `html2pdf.js` engine.
   - **Automatic Cut Avoidance**: Prevents awkward horizontal cuts through list items, checkboxes, paragraphs, headings, tables, code blocks, and callout alerts.
   - **Manual Page Breaks**: Insert `<!-- pagebreak -->` or click the **Page Break** button in the toolbar to cleanly split pages at any desired location. In the preview editor, page breaks are rendered as a subtle visual indicator.
   - Clean A4 margins and high-DPI canvas rendering.
2. **Native Print to PDF** (`Ctrl+P`):
   - Opens the browser's native print dialog for crisp vector rendering.
   - Powered by a dedicated `@media print` stylesheet that completely hides all UI buttons, editor panes, and toolbars, enforcing high-contrast black-on-white typography and preventing awkward page breaks inside code blocks and tables.

### 🎨 Themes & Design
- **Dark Mode & Light Mode**: Toggle with one click or auto-detect based on system preferences.
- **Customized Syntax Highlighting**: Offline GitHub-style code themes for Light and Dark modes.
- **GitHub-style Alerts**: Styled callouts for `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]`.
- **Live Statistics**: Real-time cursor position (`Ln X, Col Y`), character count, word count, estimated reading time, and selection count.
- **Social Media Profiles**: Dedicated GitHub and X icon links on the right side of the formatting toolbar, ready for your profile links.

---

## ⌨️ Keyboard Shortcuts

| Action | Shortcut |
| :--- | :--- |
| **Save to Disk** | <kbd>Ctrl</kbd> + <kbd>S</kbd> *(or <kbd>Cmd</kbd> + <kbd>S</kbd> on Mac)* |
| **Save As...** | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> |
| **Open File** | <kbd>Ctrl</kbd> + <kbd>O</kbd> |
| **New Document** | <kbd>Alt</kbd> + <kbd>N</kbd> |
| **Print / Native PDF** | <kbd>Ctrl</kbd> + <kbd>P</kbd> |
| **Bold Selection** | <kbd>Ctrl</kbd> + <kbd>B</kbd> |
| **Italic Selection** | <kbd>Ctrl</kbd> + <kbd>I</kbd> |
| **Insert Link** | <kbd>Ctrl</kbd> + <kbd>K</kbd> |
| **Indent / Unindent** | <kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd> |
| **Toggle Fullscreen** | <kbd>F11</kbd> |
| **Page Break (PDF)** | `<!-- pagebreak -->` (or toolbar button) |
| **Reset Split View** | Double-click the center divider |

---

## 🚀 How to Run Locally

Because this application has zero backend requirements and all libraries are hosted in the `vendor/` folder, you can run it in any of the following ways:

### Option 1: Direct File Opening
Double-click `index.html` or open it in your browser (`file:///path/to/novamd/index.html`).

### Option 2: Local HTTP Server (Recommended for File System Access API)
Run any local static server:
```bash
# Using Python
python3 -m http.server 8080

# Or using Node.js / npx
npx serve .
```
Then navigate to `http://localhost:8080`.

### Option 3: Docker Compose
Run the pre-configured container using Docker Compose:
```bash
docker compose up -d
```
Then navigate to `http://localhost:8080`.

To stop the container:
```bash
docker compose down
```

---

## 🔒 Security & Privacy Architecture

- **100% Offline & Zero CDNs**: All scripts, stylesheets, fonts, and icons are vendorized locally. No external requests are made.
- **Client-Side XSS Protection**: Powered by an offline, locally vendorized **DOMPurify** engine that sanitizes all rendered Markdown before insertion into the DOM, neutralizing malicious tags, event attributes, and dangerous protocols (`javascript:`, `vbscript:`, `data:`).
- **Hardened Content Security Policy (CSP)**: Pre-configured strict CSP meta tags and Nginx response headers (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'self'`).
- **Reverse Tabnabbing Mitigation**: All external hyperlinks are automatically injected with `target="_blank" rel="noopener noreferrer"`.
- **Zero Telemetry**: No third-party tracking, analytics, or remote logging. Your documents and drafts remain strictly on your machine.

---

## 📁 Directory Structure

```
novamd/
├── index.html                 # Main application UI, layout, and dialogs
├── error.html                 # Unified 400-404 error page (with dark/light theme)
├── 404.html                   # Static hosting 404 fallback
├── favicon.svg                # Minimalist SVG favicon (black background, small caps 'n')
├── robots.txt                 # Search engine crawler configuration
├── nginx.conf                 # Hardened Nginx server configuration with 40x routing & CSP
├── docker-compose.yml         # Container orchestration configuration
├── Dockerfile                 # Lightweight Nginx container definition
├── .dockerignore              # Files excluded from container build
├── README.md                  # Project documentation
├── css/
│   ├── styles.css             # Layout, resizer, toolbar, status bar, dialogs, themes
│   ├── markdown.css           # GitHub-style markdown typography, placeholders, and callouts
│   └── print.css              # Print media query styles for clean PDF output
├── js/
│   ├── app.js                 # App coordinator, view modes, theme sync, shortcuts
│   ├── editor.js              # Textarea smart indentation, auto-pairs, line numbers
│   ├── renderer.js            # Marked.js + Highlight.js + DOMPurify security integration
│   ├── file-manager.js        # File System Access API, cross-platform fallback & autosave
│   ├── pdf-exporter.js        # Client-side html2pdf and native print export
│   ├── sample.js              # Comprehensive demo markdown document
│   └── error.js               # Error page dynamic controller & navigation
└── vendor/                    # 100% Offline libraries
    ├── purify.min.js          # DOMPurify HTML sanitizer (XSS protection)
    ├── marked.min.js          # Markdown parser
    ├── highlight.min.js       # Syntax highlighting engine
    ├── highlight-github.min.css     # Syntax theme (light)
    ├── highlight-github-dark.min.css # Syntax theme (dark)
    └── html2pdf.bundle.min.js # Client-side PDF generation engine
```


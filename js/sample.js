/**
 * Default sample markdown document to demonstrate all features.
 */
window.DEFAULT_MARKDOWN = `# novaMD — Split-Screen Editor & PDF Exporter

Welcome to **novaMD**! A fast, responsive, and completely offline Markdown editor built with pure vanilla HTML5, CSS3, and JavaScript.

> [!NOTE]
> This application runs **100% locally** in your browser. No data ever leaves your computer, and you don't need an active internet connection.

---

## ⚡ Key Features

- **Split-Screen Editing**: Live real-time preview side-by-side with your editor.
- **Draggable Divider**: Adjust pane sizes dynamically or switch to Editor-only / Preview-only view.
- **File Management**: Open and save \`.md\` files directly to your disk using the modern **File System Access API** (with cross-browser download/upload fallbacks).
- **PDF Export**: Export your rendered notes with two methods:
  1. *Direct PDF Download* (instant one-click PDF generated via \`html2pdf.js\`).
  2. *Print to PDF* (browser-native vector PDF with tailored \`@media print\` styles).
- **Synchronized Scrolling**: Smoothly mirrors your scroll position between editor and preview.
- **Light & Dark Themes**: Choose the theme that matches your working environment.

---

## 📋 Task List

- [x] Create split-screen layout with resizable divider
- [x] Real-time Markdown rendering with GFM support
- [x] Offline syntax highlighting with Highlight.js
- [x] Native file open & save with dirty state indicators
- [x] Direct client-side PDF export and print styling
- [ ] Write your next great article or documentation!

---

## 💡 Callout Alerts

> [!TIP]
> Use keyboard shortcuts like **Ctrl+S** (Cmd+S on Mac) to save your file directly, or **Ctrl+O** to open an existing Markdown file.

> [!WARNING]
> Remember to export or save your document before clearing your browser cache if relying on local draft autosave.

---

## 💻 Code Highlighting

Here is an example in **JavaScript**:

\`\`\`javascript
// Asynchronous PDF export function
async function exportToPdf(filename = 'document.pdf') {
  const element = document.getElementById('preview');
  const opt = {
    margin: [12, 12, 12, 12],
    filename: filename,
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
  };
  
  await html2pdf().set(opt).from(element).save();
  console.log('PDF exported successfully!');
}
\`\`\`

And in **Python**:

\`\`\`python
def calculate_reading_time(text: str, wpm: int = 200) -> float:
    words = len(text.strip().split())
    minutes = words / wpm
    return round(minutes, 1)

print(f"Reading time: {calculate_reading_time('Hello world')} min")
\`\`\`

---

## 📊 Comparison Table

| Feature | novaMD | Traditional Web Editors |
| :--- | :---: | :---: |
| **Offline First** | ✅ 100% Local | ❌ Requires Server |
| **Direct PDF Export** | ✅ Built-in | ⚠️ Paid / Cloud |
| **Native File System** | ✅ Direct Disk Save | ❌ Download prompts only |
| **Dark Mode** | ✅ Integrated | ⚠️ Sometimes |
| **Privacy** | 🔒 Zero Telemetry | ❌ Cloud Synced |

---

## 📖 Blockquotes & Citations

> "Simplicity is prerequisite for reliability."
> — *Edsger W. Dijkstra*

Enjoy writing! You can clear this text anytime using the **New** button in the top toolbar.
`;

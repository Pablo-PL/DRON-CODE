import { LanguageId } from '../types';
import { highlightLine } from '../lang';

export interface CodeEditorCallbacks {
  onChange?: (code: string) => void;
  onRunShortcut?: () => void;
}

/**
 * Lightweight, zero-dependency syntax-highlighted code editor supporting
 * active executing line indicators, error gutters, auto-indentation, and Tab handling.
 */
export class CodeEditor {
  private root: HTMLElement;
  private gutterEl: HTMLElement;
  private highlightEl: HTMLElement;
  private textarea: HTMLTextAreaElement;
  private lang: LanguageId = 'python';
  private activeLine: number | null = null;
  private errorLine: number | null = null;
  private callbacks: CodeEditorCallbacks;

  constructor(container: HTMLElement, callbacks: CodeEditorCallbacks = {}) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.className = 'code-editor';

    this.gutterEl = document.createElement('div');
    this.gutterEl.className = 'code-gutter';
    this.gutterEl.setAttribute('aria-hidden', 'true');

    const stage = document.createElement('div');
    stage.className = 'code-stage';

    this.highlightEl = document.createElement('pre');
    this.highlightEl.className = 'code-highlight';
    this.highlightEl.setAttribute('aria-hidden', 'true');

    this.textarea = document.createElement('textarea');
    this.textarea.id = 'code-editor-input';
    this.textarea.className = 'code-textarea';
    this.textarea.spellcheck = false;
    this.textarea.autocomplete = 'off';
    this.textarea.autocapitalize = 'off';
    this.textarea.setAttribute('aria-label', 'Edytor kodu sterującego dronem');

    stage.appendChild(this.highlightEl);
    stage.appendChild(this.textarea);
    this.root.appendChild(this.gutterEl);
    this.root.appendChild(stage);
    container.appendChild(this.root);

    this.bindEvents();
    this.render();
  }

  private bindEvents(): void {
    this.textarea.addEventListener('input', () => {
      this.errorLine = null;
      this.render();
      this.callbacks.onChange?.(this.textarea.value);
    });

    this.textarea.addEventListener('scroll', () => {
      this.highlightEl.scrollTop = this.textarea.scrollTop;
      this.highlightEl.scrollLeft = this.textarea.scrollLeft;
      this.gutterEl.scrollTop = this.textarea.scrollTop;
    });

    this.textarea.addEventListener('keydown', (e) => {
      // Ctrl+Enter / Cmd+Enter to run mission
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.callbacks.onRunShortcut?.();
        return;
      }

      // Tab / Shift+Tab indentation
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = this.textarea.selectionStart;
        const end = this.textarea.selectionEnd;
        const val = this.textarea.value;
        const indentUnit = this.lang === 'javascript' ? '  ' : '    ';

        if (!e.shiftKey) {
          this.textarea.value = val.slice(0, start) + indentUnit + val.slice(end);
          this.textarea.selectionStart = this.textarea.selectionEnd = start + indentUnit.length;
        } else {
          // Outdent current line
          const lineStart = val.lastIndexOf('\n', start - 1) + 1;
          const lineSlice = val.slice(lineStart);
          const match = lineSlice.match(/^( {1,4}|\t)/);
          if (match) {
            const removed = match[0].length;
            this.textarea.value = val.slice(0, lineStart) + val.slice(lineStart + removed);
            this.textarea.selectionStart = Math.max(lineStart, start - removed);
            this.textarea.selectionEnd = Math.max(lineStart, end - removed);
          }
        }
        this.render();
        this.callbacks.onChange?.(this.textarea.value);
        return;
      }

      // Smart Enter auto-indent
      if (e.key === 'Enter') {
        e.preventDefault();
        const start = this.textarea.selectionStart;
        const end = this.textarea.selectionEnd;
        const val = this.textarea.value;
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const currentLine = val.slice(lineStart, start);
        const leadingMatch = currentLine.match(/^[ \t]*/);
        let indent = leadingMatch ? leadingMatch[0] : '';
        const trimmed = currentLine.trim();
        const stepIndent = this.lang === 'javascript' ? '  ' : '    ';
        if (
          (this.lang === 'python' && trimmed.endsWith(':')) ||
          (this.lang !== 'python' && trimmed.endsWith('{'))
        ) {
          indent += stepIndent;
        }
        const insertion = `\n${indent}`;
        this.textarea.value = val.slice(0, start) + insertion + val.slice(end);
        this.textarea.selectionStart = this.textarea.selectionEnd = start + insertion.length;
        this.render();
        this.callbacks.onChange?.(this.textarea.value);
      }
    });
  }

  setLanguage(lang: LanguageId): void {
    this.lang = lang;
    this.render();
  }

  setValue(code: string): void {
    this.textarea.value = code;
    this.activeLine = null;
    this.errorLine = null;
    this.render();
  }

  getValue(): string {
    return this.textarea.value;
  }

  insertSnippet(snippet: string): void {
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    const val = this.textarea.value;
    const needsNewlineBefore = start > 0 && val[start - 1] !== '\n' && val[start - 1] !== ' ' && val[start - 1] !== '(' && val[start - 1] !== '!';
    const text = (needsNewlineBefore ? '\n' : '') + snippet;
    this.textarea.value = val.slice(0, start) + text + val.slice(end);
    this.textarea.focus();
    this.textarea.selectionStart = this.textarea.selectionEnd = start + text.length;
    this.render();
    this.callbacks.onChange?.(this.textarea.value);
  }

  setActiveLine(line: number | null): void {
    if (this.activeLine === line) return;
    this.activeLine = line;
    this.render();
  }

  setErrorLine(line: number | null): void {
    if (this.errorLine === line) return;
    this.errorLine = line;
    this.render();
  }

  private render(): void {
    const lines = this.textarea.value.replace(/\r\n/g, '\n').split('\n');
    const lineCount = Math.max(1, lines.length);

    let gutterHtml = '';
    let codeHtml = '';

    for (let i = 0; i < lineCount; i++) {
      const lineNum = i + 1;
      const isActive = this.activeLine === lineNum;
      const isErr = this.errorLine === lineNum;
      const cls = isErr ? ' is-error' : isActive ? ' is-active' : '';

      gutterHtml += `<div class="code-gutter-row${cls}">${isActive ? '<span class="gutter-arrow">▸</span>' : ''}${lineNum}</div>`;
      codeHtml += `<div class="code-line${cls}">${highlightLine(this.lang, lines[i] ?? '')}</div>`;
    }

    this.gutterEl.innerHTML = gutterHtml;
    this.highlightEl.innerHTML = codeHtml;
    this.highlightEl.scrollTop = this.textarea.scrollTop;
    this.highlightEl.scrollLeft = this.textarea.scrollLeft;
    this.gutterEl.scrollTop = this.textarea.scrollTop;
  }
}

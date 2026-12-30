import { LanguageId } from '../types';
import { highlightLine } from '../lang';
import { applyCompletion, CompletionMatch, getCompletions } from '../lang/autocomplete';

export interface CodeEditorCallbacks {
  onChange?: (code: string) => void;
  onRunShortcut?: () => void;
  onStepForward?: () => void;
  onStepBackward?: () => void;
}

const LINE_HEIGHT_PX = 22;
const PAD_TOP_PX = 10;
const PAD_LEFT_PX = 14;

/**
 * Syntax-highlighted code editor with active executing line indicator, error gutter,
 * smart auto-indentation, and live context-aware command autocomplete (e.g. `drone.m`).
 */
export class CodeEditor {
  private root: HTMLElement;
  private gutterEl: HTMLElement;
  private stageEl: HTMLElement;
  private highlightEl: HTMLElement;
  private textarea: HTMLTextAreaElement;
  private popupEl: HTMLElement;
  private measureEl: HTMLElement;

  private lang: LanguageId = 'python';
  private activeLine: number | null = null;
  private errorLine: number | null = null;
  private callbacks: CodeEditorCallbacks;

  private completion: CompletionMatch | null = null;
  private selectedIndex = 0;

  constructor(container: HTMLElement, callbacks: CodeEditorCallbacks = {}) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.className = 'code-editor';

    this.gutterEl = document.createElement('div');
    this.gutterEl.className = 'code-gutter';
    this.gutterEl.setAttribute('aria-hidden', 'true');

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'code-stage';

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
    this.textarea.setAttribute('aria-autocomplete', 'list');

    this.popupEl = document.createElement('div');
    this.popupEl.id = 'code-autocomplete-popup';
    this.popupEl.className = 'ac-popup';
    this.popupEl.setAttribute('role', 'listbox');
    this.popupEl.setAttribute('aria-label', 'Podpowiedzi komend');

    // Hidden character-width probe matching editor monospace metrics
    this.measureEl = document.createElement('span');
    this.measureEl.className = 'code-char-probe';
    this.measureEl.setAttribute('aria-hidden', 'true');
    this.measureEl.textContent = '0000000000';

    this.stageEl.appendChild(this.highlightEl);
    this.stageEl.appendChild(this.textarea);
    this.stageEl.appendChild(this.measureEl);
    this.stageEl.appendChild(this.popupEl);
    this.root.appendChild(this.gutterEl);
    this.root.appendChild(this.stageEl);
    container.appendChild(this.root);

    this.bindEvents();
    this.render();
  }

  private bindEvents(): void {
    this.textarea.addEventListener('input', () => {
      this.errorLine = null;
      this.render();
      this.callbacks.onChange?.(this.textarea.value);
      this.updateAutocomplete(false);
    });

    this.textarea.addEventListener('scroll', () => {
      this.highlightEl.scrollTop = this.textarea.scrollTop;
      this.highlightEl.scrollLeft = this.textarea.scrollLeft;
      this.gutterEl.scrollTop = this.textarea.scrollTop;
      if (this.completion) {
        this.positionPopup();
      }
    });

    this.textarea.addEventListener('click', () => {
      this.closeAutocomplete();
    });

    this.textarea.addEventListener('blur', () => {
      this.closeAutocomplete();
    });

    // Prevent blur before mouse click accepts a completion row
    this.popupEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });

    this.textarea.addEventListener('keydown', (e) => {
      // Ctrl+Space manually opens autocomplete
      if (e.ctrlKey && e.code === 'Space') {
        e.preventDefault();
        this.updateAutocomplete(true);
        return;
      }

      // Ctrl+Enter / Cmd+Enter runs mission
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.closeAutocomplete();
        this.callbacks.onRunShortcut?.();
        return;
      }

      // F10 = step forward, Shift+F10 = step backward
      if (e.key === 'F10') {
        e.preventDefault();
        this.closeAutocomplete();
        if (e.shiftKey) {
          this.callbacks.onStepBackward?.();
        } else {
          this.callbacks.onStepForward?.();
        }
        return;
      }

      // Keyboard navigation when autocomplete popup is open
      if (this.completion && this.completion.items.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          this.selectedIndex = (this.selectedIndex + 1) % this.completion.items.length;
          this.renderPopup();
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          this.selectedIndex =
            (this.selectedIndex - 1 + this.completion.items.length) % this.completion.items.length;
          this.renderPopup();
          return;
        }
        if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
          e.preventDefault();
          this.acceptCompletion(this.selectedIndex);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          this.closeAutocomplete();
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          this.closeAutocomplete();
        }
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

  private updateAutocomplete(manual: boolean): void {
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    if (start !== end) {
      this.closeAutocomplete();
      return;
    }

    const match = getCompletions(this.textarea.value, start, this.lang, manual);
    if (!match || match.items.length === 0) {
      this.closeAutocomplete();
      return;
    }

    this.completion = match;
    this.selectedIndex = 0;
    this.renderPopup();
    this.positionPopup();
  }

  private closeAutocomplete(): void {
    this.completion = null;
    this.selectedIndex = 0;
    this.popupEl.classList.remove('is-open');
    this.popupEl.innerHTML = '';
  }

  private acceptCompletion(idx: number): void {
    if (!this.completion) return;
    const item = this.completion.items[idx];
    if (!item) return;

    const { nextCode, nextCursor } = applyCompletion(this.textarea.value, this.completion, item);
    this.textarea.value = nextCode;
    this.textarea.focus();
    this.textarea.selectionStart = this.textarea.selectionEnd = nextCursor;

    this.closeAutocomplete();
    this.render();
    this.callbacks.onChange?.(this.textarea.value);

    // Chained trigger: accepting `drone` -> `drone.` immediately displays all drone methods
    if (item.insertText.endsWith('.')) {
      this.updateAutocomplete(false);
    }
  }

  private renderPopup(): void {
    if (!this.completion) return;
    const items = this.completion.items;

    const listHtml = items
      .map((item, i) => {
        const active = i === this.selectedIndex ? ' is-selected' : '';
        const kindCls =
          item.kind === 'Akcja'
            ? 'kind-action'
            : item.kind === 'Czujnik'
            ? 'kind-sensor'
            : item.kind === 'Funkcja'
            ? 'kind-fn'
            : 'kind-syntax';
        return `
          <button
            class="ac-item${active}"
            type="button"
            role="option"
            aria-selected="${i === this.selectedIndex ? 'true' : 'false'}"
            data-ac-index="${i}"
          >
            <span class="ac-main">
              <span class="ac-kind ${kindCls}">${item.kind}</span>
              <code class="ac-label">${this.escapeHtml(item.label)}</code>
            </span>
            <span class="ac-detail">${this.escapeHtml(item.detail)}</span>
          </button>
        `;
      })
      .join('');

    this.popupEl.innerHTML = `
      <div class="ac-list">${listHtml}</div>
      <div class="ac-footer">
        <span>Tab lub Enter: wstaw</span>
        <span>Esc: zamknij</span>
      </div>
    `;
    this.popupEl.classList.add('is-open');

    this.popupEl.querySelectorAll<HTMLButtonElement>('.ac-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.acIndex);
        this.acceptCompletion(idx);
      });
      btn.addEventListener('mouseenter', () => {
        const idx = Number(btn.dataset.acIndex);
        if (idx !== this.selectedIndex) {
          this.selectedIndex = idx;
          this.popupEl.querySelectorAll('.ac-item').forEach((el, j) => {
            el.classList.toggle('is-selected', j === idx);
            el.setAttribute('aria-selected', j === idx ? 'true' : 'false');
          });
        }
      });
    });

    const selectedEl = this.popupEl.querySelector<HTMLElement>('.ac-item.is-selected');
    selectedEl?.scrollIntoView({ block: 'nearest' });
  }

  private positionPopup(): void {
    const cursor = this.textarea.selectionStart;
    const before = this.textarea.value.slice(0, cursor);
    const lines = before.split('\n');
    const lineIdx = lines.length - 1;
    const currentLineText = lines[lineIdx];

    // Account for tab stops (tab-size: 4)
    let col = 0;
    for (const ch of currentLineText) {
      col += ch === '\t' ? 4 - (col % 4) : 1;
    }

    const probeW = this.measureEl.getBoundingClientRect().width;
    const charW = probeW > 0 ? probeW / 10 : 8.1;

    const stageW = this.stageEl.clientWidth;
    const stageH = this.stageEl.clientHeight;
    const popupW = Math.min(310, Math.max(220, stageW - 16));
    this.popupEl.style.width = `${popupW}px`;

    const rawLeft = PAD_LEFT_PX + col * charW - this.textarea.scrollLeft;
    const clampedLeft = Math.max(6, Math.min(rawLeft, stageW - popupW - 8));

    const popupH = Math.min(230, this.popupEl.offsetHeight || 190);
    const belowTop = PAD_TOP_PX + (lineIdx + 1) * LINE_HEIGHT_PX - this.textarea.scrollTop + 2;
    const aboveTop = PAD_TOP_PX + lineIdx * LINE_HEIGHT_PX - this.textarea.scrollTop - popupH - 4;

    const finalTop =
      belowTop + popupH <= stageH - 4 || aboveTop < 4
        ? Math.max(4, Math.min(belowTop, stageH - popupH - 4))
        : aboveTop;

    this.popupEl.style.left = `${Math.round(clampedLeft)}px`;
    this.popupEl.style.top = `${Math.round(finalTop)}px`;
  }

  private escapeHtml(str: string): string {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'flex' : 'none';
    if (!visible) this.closeAutocomplete();
  }

  setLanguage(lang: LanguageId): void {
    this.lang = lang;
    this.closeAutocomplete();
    this.render();
  }

  setValue(code: string): void {
    this.textarea.value = code;
    this.activeLine = null;
    this.errorLine = null;
    this.closeAutocomplete();
    this.render();
  }

  getValue(): string {
    return this.textarea.value;
  }

  insertSnippet(snippet: string): void {
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    const val = this.textarea.value;
    const needsNewlineBefore =
      start > 0 &&
      val[start - 1] !== '\n' &&
      val[start - 1] !== ' ' &&
      val[start - 1] !== '(' &&
      val[start - 1] !== '!';
    const lineStartIdx = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const lineIndent = val.slice(lineStartIdx, start).match(/^[ \t]*/)?.[0] ?? '';
    const text = (needsNewlineBefore ? `\n${lineIndent}` : '') + snippet;
    this.textarea.value = val.slice(0, start) + text + val.slice(end);
    this.textarea.focus();
    this.textarea.selectionStart = this.textarea.selectionEnd = start + text.length;
    this.closeAutocomplete();
    this.render();
    this.callbacks.onChange?.(this.textarea.value);
  }

  setActiveLine(line: number | null): void {
    if (this.activeLine === line) return;
    this.activeLine = line;
    this.syncLineStates();
    if (line !== null) {
      this.scrollToLine(line);
    }
  }

  private scrollToLine(line: number): void {
    const lineTop = PAD_TOP_PX + (line - 1) * LINE_HEIGHT_PX;
    const lineBottom = lineTop + LINE_HEIGHT_PX;
    const viewTop = this.textarea.scrollTop;
    const viewH = this.textarea.clientHeight;
    if (viewH <= 0) return;

    if (lineTop < viewTop + 16 || lineBottom > viewTop + viewH - 16) {
      const nextTop = Math.max(0, Math.round(lineTop - viewH * 0.4));
      this.textarea.scrollTop = nextTop;
      this.highlightEl.scrollTop = nextTop;
      this.gutterEl.scrollTop = nextTop;
    }
  }

  setErrorLine(line: number | null): void {
    if (this.errorLine === line) return;
    this.errorLine = line;
    this.syncLineStates();
  }

  private syncLineStates(): void {
    const gutterRows = this.gutterEl.children;
    const codeRows = this.highlightEl.children;
    const count = Math.min(gutterRows.length, codeRows.length);

    for (let i = 0; i < count; i++) {
      const lineNum = i + 1;
      const isActive = this.activeLine === lineNum;
      const isErr = this.errorLine === lineNum;

      const gRow = gutterRows[i] as HTMLElement;
      const cRow = codeRows[i] as HTMLElement;
      gRow.classList.toggle('is-active', isActive && !isErr);
      gRow.classList.toggle('is-error', isErr);
      cRow.classList.toggle('is-active', isActive && !isErr);
      cRow.classList.toggle('is-error', isErr);

      const arrow = gRow.querySelector('.gutter-arrow');
      if (isActive && !isErr && !arrow) {
        const span = document.createElement('span');
        span.className = 'gutter-arrow';
        span.textContent = '▸';
        gRow.prepend(span);
      } else if ((!isActive || isErr) && arrow) {
        arrow.remove();
      }
    }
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

      gutterHtml += `<div class="code-gutter-row${cls}">${isActive && !isErr ? '<span class="gutter-arrow">▸</span>' : ''}${lineNum}</div>`;
      codeHtml += `<div class="code-line${cls}">${highlightLine(this.lang, lines[i] ?? '')}</div>`;
    }

    this.gutterEl.innerHTML = gutterHtml;
    this.highlightEl.innerHTML = codeHtml;
    this.highlightEl.scrollTop = this.textarea.scrollTop;
    this.highlightEl.scrollLeft = this.textarea.scrollLeft;
    this.gutterEl.scrollTop = this.textarea.scrollTop;
  }
}

import { LanguageId } from '../types';
import {
  ACTION_BLOCKS,
  BLOCK_CONDITIONS,
  BlockActionKind,
  BlockConditionKind,
  BlockLintWarning,
  BlockNode,
  blocksToCodePreview,
  compileBlocks,
  countBlockNodes,
  createActionBlock,
  createControlBlock,
  deserializeBlocks,
  lintBlocks,
  serializeBlocks,
} from '../lang/blocks';

export interface BlockEditorCallbacks {
  onChange?: (serialized: string) => void;
  onSnapSound?: () => void;
}

interface SlotTarget {
  parentId: string | null; // null = root list
  branch: 'body' | 'elseBody';
}

type DragPayload =
  | { source: 'palette-action'; action: BlockActionKind }
  | { source: 'palette-control'; control: 'repeat' | 'while' | 'if' | 'if_else' }
  | { source: 'node'; id: string };

const ACTION_LABELS = new Map(ACTION_BLOCKS.map((a) => [a.action, a.label]));

/**
 * Visual Scratch-style block programming workbench with drag-and-drop,
 * 1-click insertion into targeted slots, nested loops/conditionals,
 * live bidirectional code preview, static while-loop linter, and step highlighting.
 */
export class BlockEditor {
  private root: HTMLElement;
  private paletteEl: HTMLElement;
  private canvasHeadEl: HTMLElement;
  private lintBannerEl: HTMLElement;
  private canvasListEl: HTMLElement;
  private previewWrapEl: HTMLElement;

  private blocks: BlockNode[] = [];
  private activeTarget: SlotTarget = { parentId: null, branch: 'body' };
  private activeBlockId: string | null = null;
  private errorBlockId: string | null = null;
  private lintWarnings: BlockLintWarning[] = [];
  private showCodePreview = true;
  private previewLang: Exclude<LanguageId, 'blocks'> = 'python';
  private lineToBlockId = new Map<number, string>();
  private dragPayload: DragPayload | null = null;
  private callbacks: BlockEditorCallbacks;

  constructor(container: HTMLElement, callbacks: BlockEditorCallbacks = {}) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.id = 'block-editor-root';
    this.root.className = 'block-editor';

    this.paletteEl = document.createElement('aside');
    this.paletteEl.className = 'block-palette';
    this.paletteEl.setAttribute('aria-label', 'Paleta klocków');

    const canvasWrap = document.createElement('div');
    canvasWrap.className = 'block-canvas-wrap';

    this.canvasHeadEl = document.createElement('div');
    this.canvasHeadEl.className = 'block-canvas-head';

    this.lintBannerEl = document.createElement('div');
    this.lintBannerEl.className = 'blk-lint-banner';
    this.lintBannerEl.setAttribute('role', 'status');

    this.canvasListEl = document.createElement('div');
    this.canvasListEl.className = 'block-canvas-list';

    this.previewWrapEl = document.createElement('div');
    this.previewWrapEl.className = 'blk-code-preview';

    canvasWrap.appendChild(this.canvasHeadEl);
    canvasWrap.appendChild(this.lintBannerEl);
    canvasWrap.appendChild(this.canvasListEl);
    canvasWrap.appendChild(this.previewWrapEl);
    this.root.appendChild(this.paletteEl);
    this.root.appendChild(canvasWrap);
    container.appendChild(this.root);

    this.renderPalette();
    this.renderCanvas();
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'flex' : 'none';
  }

  setValue(serialized: string): void {
    try {
      this.blocks = deserializeBlocks(serialized);
    } catch {
      this.blocks = [];
    }
    this.activeTarget = { parentId: null, branch: 'body' };
    this.activeBlockId = null;
    this.errorBlockId = null;
    this.refreshLineMap();
    this.renderCanvas();
  }

  getValue(): string {
    return serializeBlocks(this.blocks);
  }

  setActiveLine(line: number | null): void {
    const nextId = line !== null ? (this.lineToBlockId.get(line) ?? null) : null;
    if (this.activeBlockId === nextId) return;
    this.activeBlockId = nextId;
    this.syncHighlightClasses();
  }

  setErrorLine(line: number | null): void {
    const nextId = line !== null ? (this.lineToBlockId.get(line) ?? null) : null;
    if (this.errorBlockId === nextId) return;
    this.errorBlockId = nextId;
    this.syncHighlightClasses();
  }

  private refreshLineMap(): void {
    this.lineToBlockId = compileBlocks(this.blocks).lineToBlockId;
  }

  private syncHighlightClasses(): void {
    this.canvasListEl.querySelectorAll<HTMLElement>('.blk-node').forEach((el) => {
      const id = el.dataset.blockId ?? '';
      const isAct = id === this.activeBlockId;
      const isErr = id === this.errorBlockId;
      el.classList.toggle('is-active', isAct);
      el.classList.toggle('is-error', isErr);
      if (isAct) {
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  private emitChange(): void {
    this.errorBlockId = null;
    this.refreshLineMap();
    this.renderCanvas();
    this.callbacks.onSnapSound?.();
    this.callbacks.onChange?.(serializeBlocks(this.blocks));
  }

  // --- Tree Helpers ---

  private getListForSlot(target: SlotTarget): BlockNode[] | null {
    if (target.parentId === null) return this.blocks;
    const node = this.findNode(this.blocks, target.parentId);
    if (!node) return null;
    if (node.type === 'repeat' || node.type === 'while' || node.type === 'if') {
      return node.body;
    }
    if (node.type === 'if_else') {
      return target.branch === 'elseBody' ? node.elseBody : node.body;
    }
    return null;
  }

  private findNode(list: BlockNode[], id: string): BlockNode | null {
    for (const n of list) {
      if (n.id === id) return n;
      if (n.type === 'repeat' || n.type === 'while' || n.type === 'if') {
        const hit = this.findNode(n.body, id);
        if (hit) return hit;
      } else if (n.type === 'if_else') {
        const hitA = this.findNode(n.body, id);
        if (hitA) return hitA;
        const hitB = this.findNode(n.elseBody, id);
        if (hitB) return hitB;
      }
    }
    return null;
  }

  private containsNode(node: BlockNode, targetId: string): boolean {
    if (node.id === targetId) return true;
    if (node.type === 'repeat' || node.type === 'while' || node.type === 'if') {
      return node.body.some((c) => this.containsNode(c, targetId));
    }
    if (node.type === 'if_else') {
      return (
        node.body.some((c) => this.containsNode(c, targetId)) ||
        node.elseBody.some((c) => this.containsNode(c, targetId))
      );
    }
    return false;
  }

  private detachNode(list: BlockNode[], id: string): BlockNode | null {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        return list.splice(i, 1)[0];
      }
      const n = list[i];
      if (n.type === 'repeat' || n.type === 'while' || n.type === 'if') {
        const removed = this.detachNode(n.body, id);
        if (removed) return removed;
      } else if (n.type === 'if_else') {
        const rA = this.detachNode(n.body, id);
        if (rA) return rA;
        const rB = this.detachNode(n.elseBody, id);
        if (rB) return rB;
      }
    }
    return null;
  }

  private moveNodeStep(list: BlockNode[], id: string, delta: -1 | 1): boolean {
    const idx = list.findIndex((n) => n.id === id);
    if (idx !== -1) {
      const next = idx + delta;
      if (next < 0 || next >= list.length) return false;
      const [item] = list.splice(idx, 1);
      list.splice(next, 0, item);
      return true;
    }
    for (const n of list) {
      if (n.type === 'repeat' || n.type === 'while' || n.type === 'if') {
        if (this.moveNodeStep(n.body, id, delta)) return true;
      } else if (n.type === 'if_else') {
        if (this.moveNodeStep(n.body, id, delta) || this.moveNodeStep(n.elseBody, id, delta)) {
          return true;
        }
      }
    }
    return false;
  }

  private insertNewBlock(node: BlockNode, target: SlotTarget, index?: number): void {
    let dest = this.getListForSlot(target);
    if (!dest) {
      this.activeTarget = { parentId: null, branch: 'body' };
      dest = this.blocks;
    }
    if (index === undefined || index < 0 || index > dest.length) {
      dest.push(node);
    } else {
      dest.splice(index, 0, node);
    }
    // Automatically focus newly added container's inner slot so user can immediately click actions into it
    if (node.type !== 'action') {
      this.activeTarget = { parentId: node.id, branch: 'body' };
    }
    this.emitChange();
  }

  private handleDropIntoSlot(target: SlotTarget, insertIndex?: number): void {
    const payload = this.dragPayload;
    this.dragPayload = null;
    if (!payload) return;

    if (payload.source === 'palette-action') {
      this.insertNewBlock(createActionBlock(payload.action), target, insertIndex);
      return;
    }
    if (payload.source === 'palette-control') {
      this.insertNewBlock(createControlBlock(payload.control), target, insertIndex);
      return;
    }

    // Reordering an existing node
    const moving = this.findNode(this.blocks, payload.id);
    if (!moving) return;
    if (target.parentId && this.containsNode(moving, target.parentId)) {
      return; // Prevent dropping a container into itself
    }

    // Compute adjusted index if moving within the same list
    const destBefore = this.getListForSlot(target);
    if (!destBefore) return;
    const oldIdx = destBefore.findIndex((n) => n.id === payload.id);

    const detached = this.detachNode(this.blocks, payload.id);
    if (!detached) return;

    const dest = this.getListForSlot(target) ?? this.blocks;
    let finalIdx = insertIndex === undefined ? dest.length : insertIndex;
    if (oldIdx !== -1 && oldIdx < finalIdx) {
      finalIdx = Math.max(0, finalIdx - 1);
    }
    finalIdx = Math.max(0, Math.min(dest.length, finalIdx));
    dest.splice(finalIdx, 0, detached);
    this.emitChange();
  }

  // --- Palette Rendering ---

  private renderPalette(): void {
    const controlSpecs: { type: 'repeat' | 'while' | 'if' | 'if_else'; label: string }[] = [
      { type: 'repeat', label: 'Powtórz N razy' },
      { type: 'while', label: 'Dopóki (warunek)' },
      { type: 'if', label: 'Jeżeli (warunek)' },
      { type: 'if_else', label: 'Jeżeli / inaczej' },
    ];

    this.paletteEl.innerHTML = `
      <div class="blk-pal-group">
        <div class="blk-pal-title">Akcje drona</div>
        <div class="blk-pal-list">
          ${ACTION_BLOCKS.map(
            (a) => `
            <button
              class="blk-pal-btn is-action"
              type="button"
              draggable="true"
              data-pal-action="${a.action}"
              title="Kliknij lub przeciągnij: ${a.shortDesc}"
            >${a.label}</button>
          `
          ).join('')}
        </div>
      </div>

      <div class="blk-pal-group">
        <div class="blk-pal-title">Pętle i warunki</div>
        <div class="blk-pal-list">
          ${controlSpecs
            .map(
              (c) => `
            <button
              class="blk-pal-btn is-control"
              type="button"
              draggable="true"
              data-pal-control="${c.type}"
              title="Kliknij lub przeciągnij blok sterujący"
            >${c.label}</button>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    this.paletteEl.querySelectorAll<HTMLButtonElement>('[data-pal-action]').forEach((btn) => {
      const action = btn.dataset.palAction as BlockActionKind;
      btn.addEventListener('click', () => {
        this.insertNewBlock(createActionBlock(action), this.activeTarget);
      });
      btn.addEventListener('dragstart', (e) => {
        this.dragPayload = { source: 'palette-action', action };
        e.dataTransfer?.setData('text/plain', action);
      });
      btn.addEventListener('dragend', () => {
        this.dragPayload = null;
        this.clearDropIndicators();
      });
    });

    this.paletteEl.querySelectorAll<HTMLButtonElement>('[data-pal-control]').forEach((btn) => {
      const control = btn.dataset.palControl as 'repeat' | 'while' | 'if' | 'if_else';
      btn.addEventListener('click', () => {
        this.insertNewBlock(createControlBlock(control), this.activeTarget);
      });
      btn.addEventListener('dragstart', (e) => {
        this.dragPayload = { source: 'palette-control', control };
        e.dataTransfer?.setData('text/plain', control);
      });
      btn.addEventListener('dragend', () => {
        this.dragPayload = null;
        this.clearDropIndicators();
      });
    });
  }

  private clearDropIndicators(): void {
    this.canvasListEl.querySelectorAll('.is-drop-over').forEach((el) => {
      el.classList.remove('is-drop-over');
    });
  }

  // --- Program Canvas Rendering ---

  private describeTarget(): string {
    if (this.activeTarget.parentId === null) return 'Program główny';
    const parent = this.findNode(this.blocks, this.activeTarget.parentId);
    if (!parent) return 'Program główny';
    if (parent.type === 'repeat') return `Wnętrze: Powtórz (${parent.times}x)`;
    if (parent.type === 'while') return 'Wnętrze: Dopóki';
    if (parent.type === 'if') return 'Wnętrze: Jeżeli';
    if (parent.type === 'if_else') {
      return this.activeTarget.branch === 'elseBody'
        ? 'Gałąź: W przeciwnym razie'
        : 'Gałąź: Jeżeli (prawda)';
    }
    return 'Program główny';
  }

  private renderCanvas(): void {
    // Validate activeTarget still exists
    if (this.activeTarget.parentId && !this.findNode(this.blocks, this.activeTarget.parentId)) {
      this.activeTarget = { parentId: null, branch: 'body' };
    }

    const totalBlocks = this.blocks.length === 0 ? 0 : countBlockNodes(this.blocks);
    const isRootTarget = this.activeTarget.parentId === null;
    this.lintWarnings = lintBlocks(this.blocks);

    this.canvasHeadEl.innerHTML = `
      <span class="blk-head-count">Klocki: <strong>${totalBlocks}</strong></span>
      <span class="blk-head-target">
        Cel: <strong>${this.describeTarget()}</strong>
        ${!isRootTarget ? '<button class="btn-link" id="blk-target-root" type="button">Główny</button>' : ''}
      </span>
      <div class="blk-head-actions">
        <button class="btn-link" id="blk-toggle-preview" type="button">${this.showCodePreview ? 'Ukryj kod' : 'Podgląd kodu'}</button>
        <button class="btn-link" id="blk-clear-all" type="button">Wyczyść</button>
      </div>
    `;

    this.canvasHeadEl.querySelector('#blk-target-root')?.addEventListener('click', () => {
      this.activeTarget = { parentId: null, branch: 'body' };
      this.renderCanvas();
    });

    this.canvasHeadEl.querySelector('#blk-toggle-preview')?.addEventListener('click', () => {
      this.showCodePreview = !this.showCodePreview;
      this.renderCanvas();
    });

    this.canvasHeadEl.querySelector('#blk-clear-all')?.addEventListener('click', () => {
      this.blocks = [];
      this.activeTarget = { parentId: null, branch: 'body' };
      this.emitChange();
    });

    // Static while-loop / empty-block linter warnings
    if (this.lintWarnings.length > 0) {
      const hasErr = this.lintWarnings.some((w) => w.severity === 'error');
      this.lintBannerEl.style.display = 'flex';
      this.lintBannerEl.className = `blk-lint-banner ${hasErr ? 'is-err' : 'is-warn'}`;
      this.lintBannerEl.innerHTML = this.lintWarnings
        .slice(0, 2)
        .map((w) => `<div class="blk-lint-row">${w.severity === 'error' ? '[BŁĄD]' : '[UWAGA]'} ${this.escapeHtml(w.message)}</div>`)
        .join('');
    } else {
      this.lintBannerEl.style.display = 'none';
      this.lintBannerEl.innerHTML = '';
    }

    this.canvasListEl.innerHTML = '';
    const rootSlot = this.buildSlotElement(this.blocks, { parentId: null, branch: 'body' }, true);
    this.canvasListEl.appendChild(rootSlot);

    // Mark blocks that triggered linter warnings
    const warnById = new Map(this.lintWarnings.map((w) => [w.blockId, w]));
    this.canvasListEl.querySelectorAll<HTMLElement>('.blk-node').forEach((el) => {
      const w = warnById.get(el.dataset.blockId ?? '');
      el.classList.toggle('is-lint-warn', w?.severity === 'warn');
      el.classList.toggle('is-lint-err', w?.severity === 'error');
    });

    this.renderCodePreview();
    this.syncHighlightClasses();
  }

  private renderCodePreview(): void {
    if (!this.showCodePreview) {
      this.previewWrapEl.style.display = 'none';
      return;
    }
    this.previewWrapEl.style.display = 'flex';
    const generated = blocksToCodePreview(this.blocks, this.previewLang);
    const langs: { id: Exclude<LanguageId, 'blocks'>; label: string }[] = [
      { id: 'python', label: 'Python' },
      { id: 'javascript', label: 'JS' },
      { id: 'java', label: 'Java' },
      { id: 'c', label: 'C' },
    ];
    this.previewWrapEl.innerHTML = `
      <div class="blk-preview-bar">
        <span class="blk-preview-title">Wygenerowany kod</span>
        <div class="blk-preview-langs">
          ${langs
            .map(
              (l) =>
                `<button type="button" class="blk-plang-btn${l.id === this.previewLang ? ' is-active' : ''}" data-plang="${l.id}">${l.label}</button>`
            )
            .join('')}
        </div>
      </div>
      <pre class="blk-preview-pre">${this.escapeHtml(generated)}</pre>
    `;

    this.previewWrapEl.querySelectorAll<HTMLButtonElement>('[data-plang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.previewLang = btn.dataset.plang as Exclude<LanguageId, 'blocks'>;
        this.renderCodePreview();
      });
    });
  }

  private escapeHtml(str: string): string {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private buildSlotElement(list: BlockNode[], target: SlotTarget, isRoot: boolean): HTMLElement {
    const slotEl = document.createElement('div');
    const isTargeted =
      this.activeTarget.parentId === target.parentId && this.activeTarget.branch === target.branch;
    slotEl.className = `blk-slot${isRoot ? ' is-root' : ''}${isTargeted ? ' is-target' : ''}`;

    slotEl.addEventListener('click', (e) => {
      if (e.target === slotEl || (e.target as HTMLElement).classList.contains('blk-empty-hint')) {
        e.stopPropagation();
        this.activeTarget = target;
        this.renderCanvas();
      }
    });

    slotEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.clearDropIndicators();
      slotEl.classList.add('is-drop-over');
    });

    slotEl.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.clearDropIndicators();
      this.handleDropIntoSlot(target);
    });

    if (list.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'blk-empty-hint';
      hint.textContent = isRoot
        ? 'Kliknij klocek z palety po lewej albo przeciągnij go tutaj'
        : isTargeted
        ? 'Wybrane miejsce — klikaj klocki z palety, aby dodać tutaj'
        : 'Kliknij to pole lub upuść klocek do środka';
      slotEl.appendChild(hint);
      return slotEl;
    }

    list.forEach((node, idx) => {
      slotEl.appendChild(this.buildNodeElement(node, target, idx, list.length));
    });

    // Clickable footer target bar inside containers when already populated
    if (!isRoot) {
      const addTarget = document.createElement('button');
      addTarget.type = 'button';
      addTarget.className = `blk-slot-select${isTargeted ? ' is-selected' : ''}`;
      addTarget.textContent = isTargeted ? 'Aktywny cel wstawiania' : '+ Wstawiaj klocki tutaj';
      addTarget.addEventListener('click', (e) => {
        e.stopPropagation();
        this.activeTarget = target;
        this.renderCanvas();
      });
      slotEl.appendChild(addTarget);
    }

    return slotEl;
  }

  private buildNodeElement(
    node: BlockNode,
    parentTarget: SlotTarget,
    index: number,
    siblingCount: number
  ): HTMLElement {
    const el = document.createElement('div');
    const isAction = node.type === 'action';
    el.className = `blk-node ${isAction ? 'is-action' : 'is-control'}`;
    el.dataset.blockId = node.id;
    el.draggable = true;

    el.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      this.dragPayload = { source: 'node', id: node.id };
      e.dataTransfer?.setData('text/plain', node.id);
    });
    el.addEventListener('dragend', () => {
      this.dragPayload = null;
      this.clearDropIndicators();
    });
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.clearDropIndicators();
      el.classList.add('is-drop-over');
    });
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.clearDropIndicators();
      this.handleDropIntoSlot(parentTarget, index);
    });

    // Header row
    const head = document.createElement('div');
    head.className = 'blk-node-head';

    const left = document.createElement('div');
    left.className = 'blk-node-main';

    const grip = document.createElement('span');
    grip.className = 'blk-grip';
    grip.setAttribute('aria-hidden', 'true');
    grip.textContent = '⋮⋮';
    left.appendChild(grip);

    if (node.type === 'action') {
      const lbl = document.createElement('span');
      lbl.className = 'blk-title';
      lbl.textContent = ACTION_LABELS.get(node.action) ?? node.action;
      left.appendChild(lbl);
    } else if (node.type === 'repeat') {
      const prefix = document.createElement('span');
      prefix.className = 'blk-title';
      prefix.textContent = 'Powtórz';
      left.appendChild(prefix);

      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'blk-step-btn';
      decBtn.textContent = '−';
      decBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        node.times = Math.max(1, node.times - 1);
        this.emitChange();
      });

      const numInput = document.createElement('input');
      numInput.type = 'number';
      numInput.className = 'blk-num-input';
      numInput.min = '1';
      numInput.max = '30';
      numInput.value = String(node.times);
      numInput.setAttribute('aria-label', 'Liczba powtórzeń');
      numInput.addEventListener('click', (e) => e.stopPropagation());
      numInput.addEventListener('change', () => {
        const parsed = Math.max(1, Math.min(30, Math.trunc(Number(numInput.value) || 1)));
        node.times = parsed;
        this.emitChange();
      });

      const incBtn = document.createElement('button');
      incBtn.type = 'button';
      incBtn.className = 'blk-step-btn';
      incBtn.textContent = '+';
      incBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        node.times = Math.min(30, node.times + 1);
        this.emitChange();
      });

      const suffix = document.createElement('span');
      suffix.className = 'blk-title-sub';
      suffix.textContent = 'razy';

      left.appendChild(decBtn);
      left.appendChild(numInput);
      left.appendChild(incBtn);
      left.appendChild(suffix);
    } else {
      const kw = document.createElement('span');
      kw.className = 'blk-title';
      kw.textContent = node.type === 'while' ? 'Dopóki' : 'Jeżeli';
      left.appendChild(kw);

      const select = document.createElement('select');
      select.className = 'blk-select';
      select.setAttribute('aria-label', 'Warunek czujnika');
      for (const c of BLOCK_CONDITIONS) {
        const opt = document.createElement('option');
        opt.value = c.cond;
        opt.textContent = c.label;
        opt.selected = c.cond === node.cond;
        select.appendChild(opt);
      }
      select.addEventListener('click', (e) => e.stopPropagation());
      select.addEventListener('change', () => {
        node.cond = select.value as BlockConditionKind;
        this.emitChange();
      });
      left.appendChild(select);
    }

    // Node action controls (move up, move down, delete)
    const controls = document.createElement('div');
    controls.className = 'blk-node-tools';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'blk-tool-btn';
    upBtn.textContent = '↑';
    upBtn.title = 'Przesuń wyżej';
    upBtn.disabled = index === 0;
    upBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.moveNodeStep(this.blocks, node.id, -1)) this.emitChange();
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'blk-tool-btn';
    downBtn.textContent = '↓';
    downBtn.title = 'Przesuń niżej';
    downBtn.disabled = index === siblingCount - 1;
    downBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.moveNodeStep(this.blocks, node.id, 1)) this.emitChange();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'blk-tool-btn is-del';
    delBtn.textContent = '×';
    delBtn.title = 'Usuń klocek';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.detachNode(this.blocks, node.id);
      this.emitChange();
    });

    controls.appendChild(upBtn);
    controls.appendChild(downBtn);
    controls.appendChild(delBtn);

    head.appendChild(left);
    head.appendChild(controls);
    el.appendChild(head);

    // Nested slot(s) for control containers
    if (node.type === 'repeat' || node.type === 'while' || node.type === 'if') {
      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'blk-children';
      bodyWrap.appendChild(
        this.buildSlotElement(node.body, { parentId: node.id, branch: 'body' }, false)
      );
      el.appendChild(bodyWrap);
    } else if (node.type === 'if_else') {
      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'blk-children';
      bodyWrap.appendChild(
        this.buildSlotElement(node.body, { parentId: node.id, branch: 'body' }, false)
      );
      el.appendChild(bodyWrap);

      const elseHead = document.createElement('div');
      elseHead.className = 'blk-else-divider';
      elseHead.textContent = 'W przeciwnym razie';
      el.appendChild(elseHead);

      const elseWrap = document.createElement('div');
      elseWrap.className = 'blk-children';
      elseWrap.appendChild(
        this.buildSlotElement(node.elseBody, { parentId: node.id, branch: 'elseBody' }, false)
      );
      el.appendChild(elseWrap);
    }

    return el;
  }
}

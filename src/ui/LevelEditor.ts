import {
  Direction,
  DuelKind,
  GameModeId,
  LaserDef,
  LevelDef,
  ModeRulesDef,
  PackageDef,
  PackageWeight,
  SwitchGateLink,
  WindMode,
  WindZoneDef,
} from '../types';
import {
  createDefaultSandboxLevel,
  decodeLevelFromHash,
  encodeLevelToHash,
  exportLevelJson,
  importLevelJson,
} from '../levels/customLevel';
import { DIR_NAMES } from '../engine/simulator';
import { GAME_MODES } from '../modes/catalog';
import { FAULT_PRESETS, FaultPresetId, getFaultRulesForLevel } from '../modes/faults';

export type PaintTool =
  | 'floor'
  | 'wall'
  | 'start'
  | 'goal'
  | 'dropzone'
  | 'charger'
  | 'scanzone'
  | 'switch'
  | 'gate'
  | 'laser'
  | 'wind'
  | 'package';

export interface LevelEditorCallbacks {
  onApplySandbox: (level: LevelDef) => void;
}

/**
 * Interactive Grid & Mission Editor for Sandbox mode.
 * Supports painting all tile types, timed switch-gate links, configurable lasers,
 * wind push/drain zones, package weights, fog of war, battery limits, v3 modeRules,
 * JSON I/O, and shareable `#level=...` URL hash generation.
 */
export class LevelEditorModal {
  private backdrop: HTMLElement;
  private callbacks: LevelEditorCallbacks;

  private draft: LevelDef = createDefaultSandboxLevel();
  private activeTool: PaintTool = 'wall';
  private paintDir: Direction = 1;
  private laserPeriod = 3;
  private laserActiveDur = 1;
  private laserPhase = 0;
  private laserAxis: 'h' | 'v' = 'v';
  private windMode: WindMode = 'push';
  private pkgWeight: PackageWeight = 'standard';
  private gateDuration = 0; // 0 = permanent open
  private modeDefault: GameModeId = 'campaign';
  private modeFaultPreset: FaultPresetId | 'none' = 'none';
  private modeDuelKind: DuelKind = 'race';
  private modeEcoTarget = 850;
  private statusText = '';
  private ioBoxValue = '';

  constructor(parent: HTMLElement, callbacks: LevelEditorCallbacks) {
    this.callbacks = callbacks;
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'level-editor-backdrop';
    this.backdrop.className = 'modal-backdrop';
    parent.appendChild(this.backdrop);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        this.close();
      }
    });
  }

  open(baseLevel?: LevelDef): void {
    if (baseLevel) {
      this.draft = JSON.parse(JSON.stringify(baseLevel)) as LevelDef;
      this.draft.isCustom = true;
      if (!this.draft.id.startsWith('custom-')) {
        this.draft.id = `custom-${Date.now().toString(36)}`;
        this.draft.number = 'SBX';
        this.draft.chapter = 0;
        this.draft.chapterTitle = 'Sandbox i Edytor';
        this.draft.title = `${baseLevel.title} (Edycja)`;
      }
    } else {
      this.draft = createDefaultSandboxLevel();
    }
    this.modeDefault = this.draft.modeRules?.defaultMode ?? 'campaign';
    this.modeFaultPreset = this.draft.modeRules?.faults?.length ? 'auto' : 'none';
    this.modeDuelKind = this.draft.modeRules?.duelKind ?? 'race';
    this.modeEcoTarget = this.draft.modeRules?.ecoTargetScore ?? 850;
    this.statusText = 'Klikaj pola na siatce, aby malować wybranym narzędziem.';
    this.ioBoxValue = '';
    this.render();
    this.backdrop.classList.add('is-open');
  }

  private syncDraftModeRules(): void {
    const rules: ModeRulesDef = { ...(this.draft.modeRules ?? {}) };
    if (this.modeDefault !== 'campaign') rules.defaultMode = this.modeDefault;
    else delete rules.defaultMode;

    if (this.modeFaultPreset !== 'none') {
      rules.faults = getFaultRulesForLevel(this.draft, this.modeFaultPreset);
    } else {
      delete rules.faults;
    }

    if (this.modeDefault === 'duel') rules.duelKind = this.modeDuelKind;
    else delete rules.duelKind;

    if (this.modeEcoTarget !== 850 || this.modeDefault === 'eco') {
      rules.ecoTargetScore = this.modeEcoTarget;
    } else {
      delete rules.ecoTargetScore;
    }

    this.draft.modeRules = Object.keys(rules).length > 0 ? rules : undefined;
  }

  close(): void {
    this.backdrop.classList.remove('is-open');
  }

  private resizeGrid(newW: number, newH: number): void {
    const w = Math.max(5, Math.min(13, newW));
    const h = Math.max(5, Math.min(11, newH));
    const nextGrid: string[] = [];
    for (let y = 0; y < h; y++) {
      let row = '';
      for (let x = 0; x < w; x++) {
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
          row += '#';
        } else {
          const oldCh = this.draft.grid[y]?.[x];
          row += oldCh && oldCh !== '#' ? oldCh : '.';
        }
      }
      nextGrid.push(row);
    }
    this.draft.width = w;
    this.draft.height = h;
    this.draft.grid = nextGrid;
    this.draft.start.x = Math.max(1, Math.min(w - 2, this.draft.start.x));
    this.draft.start.y = Math.max(1, Math.min(h - 2, this.draft.start.y));
    this.draft.packages = (this.draft.packages ?? []).filter((p) => p.x < w - 1 && p.y < h - 1);
    this.draft.lasers = (this.draft.lasers ?? []).filter((l) => l.x < w - 1 && l.y < h - 1);
    this.draft.winds = (this.draft.winds ?? []).filter((wd) => wd.x < w - 1 && wd.y < h - 1);
    this.rebuildAutoLinks();
  }

  private setTileChar(x: number, y: number, ch: string): void {
    const row = this.draft.grid[y];
    if (!row) return;
    this.draft.grid[y] = row.slice(0, x) + ch + row.slice(x + 1);
  }

  private clearCellEntities(x: number, y: number): void {
    this.draft.packages = (this.draft.packages ?? []).filter((p) => !(p.x === x && p.y === y));
    this.draft.lasers = (this.draft.lasers ?? []).filter((l) => !(l.x === x && l.y === y));
    this.draft.winds = (this.draft.winds ?? []).filter((w) => !(w.x === x && w.y === y));
  }

  private rebuildAutoLinks(): void {
    // Pair every S tile with nearest B tile cleanly
    const switches: { x: number; y: number }[] = [];
    const gates: { x: number; y: number }[] = [];
    for (let y = 0; y < this.draft.height; y++) {
      for (let x = 0; x < this.draft.width; x++) {
        const ch = this.draft.grid[y][x];
        if (ch === 'S') switches.push({ x, y });
        if (ch === 'B') gates.push({ x, y });
      }
    }
    const prevDuration = this.draft.links?.[0]?.duration ?? (this.gateDuration > 0 ? this.gateDuration : undefined);
    const links: SwitchGateLink[] = [];
    switches.forEach((sw, i) => {
      const gate = gates[i] ?? gates[0];
      if (gate) {
        links.push({
          switchPos: sw,
          gatePos: gate,
          duration: this.gateDuration > 0 ? this.gateDuration : prevDuration,
        });
      }
    });
    this.draft.links = links;
  }

  private paintCell(x: number, y: number): void {
    // Keep outer walls closed unless explicitly painting floor/goal inside
    const isBorder = x === 0 || y === 0 || x === this.draft.width - 1 || y === this.draft.height - 1;
    if (isBorder && this.activeTool !== 'wall') {
      this.statusText = 'Zewnętrzna ramka mapy pozostaje ścianą (#), aby dron nie uciekł poza planszę.';
      this.render();
      return;
    }

    switch (this.activeTool) {
      case 'floor':
        this.setTileChar(x, y, '.');
        this.clearCellEntities(x, y);
        break;
      case 'wall':
        this.setTileChar(x, y, '#');
        this.clearCellEntities(x, y);
        break;
      case 'start':
        this.setTileChar(x, y, '.');
        this.draft.start = { x, y, dir: this.paintDir };
        break;
      case 'goal':
        this.setTileChar(x, y, 'G');
        this.clearCellEntities(x, y);
        break;
      case 'dropzone':
        this.setTileChar(x, y, 'D');
        break;
      case 'charger':
        this.setTileChar(x, y, 'C');
        break;
      case 'scanzone':
        this.setTileChar(x, y, 'Z');
        break;
      case 'switch':
        this.setTileChar(x, y, 'S');
        this.rebuildAutoLinks();
        break;
      case 'gate':
        this.setTileChar(x, y, 'B');
        this.rebuildAutoLinks();
        break;
      case 'laser': {
        this.setTileChar(x, y, '.');
        const list: LaserDef[] = (this.draft.lasers ?? []).filter((l) => !(l.x === x && l.y === y));
        list.push({
          id: `L${list.length + 1}`,
          x,
          y,
          axis: this.laserAxis,
          period: this.laserPeriod,
          activeDuration: Math.min(this.laserActiveDur, this.laserPeriod - 1),
          phase: this.laserPhase % this.laserPeriod,
        });
        this.draft.lasers = list;
        break;
      }
      case 'wind': {
        this.setTileChar(x, y, '.');
        const list: WindZoneDef[] = (this.draft.winds ?? []).filter((w) => !(w.x === x && w.y === y));
        list.push({ x, y, dir: this.paintDir, mode: this.windMode });
        this.draft.winds = list;
        break;
      }
      case 'package': {
        this.setTileChar(x, y, '.');
        const list: PackageDef[] = (this.draft.packages ?? []).filter((p) => !(p.x === x && p.y === y));
        const id = String.fromCharCode(65 + (list.length % 26));
        list.push({
          id,
          x,
          y,
          color: list.length % 2 === 0 ? 'amber' : 'cyan',
          weight: this.pkgWeight,
        });
        this.draft.packages = list;
        this.draft.requireAllPackages = list.length > 0;
        break;
      }
    }

    this.rebuildAutoLinks();
    this.statusText = `Zaktualizowano pole (${x}, ${y}).`;
    this.render();
  }

  private render(): void {
    const tools: { id: PaintTool; label: string; glyph: string }[] = [
      { id: 'wall', label: 'Ściana', glyph: '#' },
      { id: 'floor', label: 'Podłoga / Gumka', glyph: '.' },
      { id: 'start', label: 'Start drona', glyph: 'DR' },
      { id: 'goal', label: 'Cel (G)', glyph: 'G' },
      { id: 'scanzone', label: 'Zwiad (Z)', glyph: 'Z' },
      { id: 'package', label: 'Paczka', glyph: 'P' },
      { id: 'dropzone', label: 'Zrzut (D)', glyph: 'D' },
      { id: 'charger', label: 'Ładowarka (C)', glyph: 'C' },
      { id: 'switch', label: 'Przełącznik (S)', glyph: 'S' },
      { id: 'gate', label: 'Brama (B)', glyph: 'B' },
      { id: 'laser', label: 'Laser', glyph: 'L' },
      { id: 'wind', label: 'Wiatr', glyph: 'W' },
    ];

    const pkgByPos = new Map((this.draft.packages ?? []).map((p) => [`${p.x},${p.y}`, p]));
    const laserByPos = new Map((this.draft.lasers ?? []).map((l) => [`${l.x},${l.y}`, l]));
    const windByPos = new Map((this.draft.winds ?? []).map((w) => [`${w.x},${w.y}`, w]));

    let gridHtml = '';
    for (let y = 0; y < this.draft.height; y++) {
      for (let x = 0; x < this.draft.width; x++) {
        const ch = this.draft.grid[y][x];
        const key = `${x},${y}`;
        const isStart = this.draft.start.x === x && this.draft.start.y === y;
        const pkg = pkgByPos.get(key);
        const laser = laserByPos.get(key);
        const wind = windByPos.get(key);

        let cls = 'le-cell';
        let label = '';
        if (ch === '#') {
          cls += ' is-wall';
          label = '#';
        } else if (isStart) {
          cls += ' is-start';
          label = `S:${DIR_NAMES[this.draft.start.dir]}`;
        } else if (ch === 'G') {
          cls += ' is-goal';
          label = 'G';
        } else if (ch === 'D') {
          cls += ' is-drop';
          label = 'D';
        } else if (ch === 'C') {
          cls += ' is-charger';
          label = 'C';
        } else if (ch === 'Z') {
          cls += ' is-scan';
          label = 'Z';
        } else if (ch === 'S') {
          cls += ' is-switch';
          label = 'SW';
        } else if (ch === 'B') {
          cls += ' is-gate';
          label = 'B';
        } else if (laser) {
          cls += ' is-laser';
          label = `${laser.id}`;
        } else if (wind) {
          cls += wind.mode === 'push' ? ' is-wind-push' : ' is-wind-drain';
          label = `W:${DIR_NAMES[wind.dir]}`;
        } else if (pkg) {
          cls += ' is-pkg';
          const tag = pkg.weight === 'heavy' ? '2x' : pkg.weight === 'fragile' ? '!' : '';
          label = `${pkg.id}${tag}`;
        }

        gridHtml += `<button type="button" class="${cls}" data-gx="${x}" data-gy="${y}" title="Pole (${x}, ${y})">${label}</button>`;
      }
    }

    this.backdrop.innerHTML = `
      <div class="le-modal" role="dialog" aria-modal="true" aria-label="Kreator Misji i Sandbox">
        <div class="modal-head">
          <h2>Kreator Misji i Tryb Sandbox</h2>
          <button id="le-close" class="modal-close" type="button" aria-label="Zamknij">×</button>
        </div>

        <div class="le-body">
          <div class="le-sidebar">
            <div class="le-section">
              <label class="le-field-label" for="le-title">Nazwa misji</label>
              <input id="le-title" class="le-input" type="text" value="${this.escapeAttr(this.draft.title)}" />
            </div>

            <div class="le-section le-row-2">
              <div>
                <label class="le-field-label" for="le-w">Szerokość</label>
                <input id="le-w" class="le-input" type="number" min="5" max="13" value="${this.draft.width}" />
              </div>
              <div>
                <label class="le-field-label" for="le-h">Wysokość</label>
                <input id="le-h" class="le-input" type="number" min="5" max="11" value="${this.draft.height}" />
              </div>
            </div>

            <div class="le-section">
              <div class="le-field-label">Narzędzie malowania</div>
              <div class="le-tools-grid">
                ${tools
                  .map(
                    (t) => `
                  <button type="button" class="le-tool-btn${t.id === this.activeTool ? ' is-active' : ''}" data-tool="${t.id}">
                    <span class="le-tool-glyph">${t.glyph}</span>
                    <span>${t.label}</span>
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            ${this.renderToolOptions()}

            <div class="le-section">
              <div class="le-field-label">Parametry misji</div>
              <label class="le-check">
                <input id="le-fog" type="checkbox"${this.draft.fogOfWar ? ' checked' : ''} />
                <span>Mgła wojny (fogOfWar)</span>
              </label>
              <div class="le-slider-row">
                <label for="le-bat">Limit baterii: <strong>${this.draft.maxBattery ?? '∞'}</strong></label>
                <input id="le-bat" type="range" min="0" max="40" value="${this.draft.maxBattery ?? 0}" />
              </div>
              <div class="le-slider-row">
                <label for="le-gate-dur">Czas bramy (S-B): <strong>${this.gateDuration === 0 ? 'Stała' : `${this.gateDuration} tur`}</strong></label>
                <input id="le-gate-dur" type="range" min="0" max="16" value="${this.gateDuration}" />
              </div>
            </div>

            <div class="le-section le-subpanel">
              <div class="le-field-label">Reguły trybu (JSON / #level)</div>
              <label class="le-field-label" for="le-mode-default">Domyślny tryb gry</label>
              <select id="le-mode-default" class="le-input">
                ${GAME_MODES.map(
                  (m) =>
                    `<option value="${m.id}"${m.id === this.modeDefault ? ' selected' : ''}>${m.label}</option>`
                ).join('')}
              </select>
              <label class="le-field-label" for="le-mode-fault" style="margin-top:6px;">Wstrzykiwanie awarii</label>
              <select id="le-mode-fault" class="le-input">
                <option value="none"${this.modeFaultPreset === 'none' ? ' selected' : ''}>Brak awarii</option>
                ${FAULT_PRESETS.map(
                  (p) =>
                    `<option value="${p.id}"${p.id === this.modeFaultPreset ? ' selected' : ''}>${p.label}</option>`
                ).join('')}
              </select>
              ${
                this.modeDefault === 'duel'
                  ? `
                <div class="le-dir-row" style="margin-top:6px;">
                  <button type="button" class="le-mini-btn${this.modeDuelKind === 'race' ? ' is-active' : ''}" data-mduel="race">Wyścig</button>
                  <button type="button" class="le-mini-btn${this.modeDuelKind === 'relay' ? ' is-active' : ''}" data-mduel="relay">Sztafeta</button>
                </div>
              `
                  : ''
              }
              <div class="le-slider-row" style="margin-top:6px;">
                <label for="le-eco-target">Cel Eco: <strong>${this.modeEcoTarget} pkt</strong></label>
                <input id="le-eco-target" type="range" min="600" max="1400" step="25" value="${this.modeEcoTarget}" />
              </div>
            </div>
          </div>

          <div class="le-main">
            <div class="le-grid-wrap">
              <div class="le-grid" style="grid-template-columns: repeat(${this.draft.width}, 1fr);">
                ${gridHtml}
              </div>
            </div>
            <div class="le-status">${this.escapeHtml(this.statusText)}</div>

            <div class="le-io-section">
              <div class="le-io-buttons">
                <button id="le-btn-export" class="btn-outline" type="button">Eksportuj JSON</button>
                <button id="le-btn-share" class="btn-outline" type="button">Generuj link (#level)</button>
                <button id="le-btn-import" class="btn-outline" type="button">Importuj JSON / link</button>
                <button id="le-btn-new" class="btn-subtle" type="button">Nowa czysta mapa</button>
              </div>
              <textarea id="le-io-text" class="le-io-textarea" rows="3" placeholder="Tutaj pojawi się JSON lub kod #level=... do skopiowania / wklejenia...">${this.escapeHtml(this.ioBoxValue)}</textarea>
            </div>
          </div>
        </div>

        <div class="le-footer">
          <button id="le-cancel" class="btn-outline" type="button">Anuluj</button>
          <button id="le-apply" class="btn-primary" type="button">Testuj w Sandbox 3D</button>
        </div>
      </div>
    `;

    this.bindModalEvents();
  }

  private renderToolOptions(): string {
    if (this.activeTool === 'start' || this.activeTool === 'wind') {
      return `
        <div class="le-section le-subpanel">
          <div class="le-field-label">Kierunek (${this.activeTool === 'start' ? 'startu' : 'wiatru'})</div>
          <div class="le-dir-row">
            ${([0, 1, 2, 3] as Direction[])
              .map(
                (d) =>
                  `<button type="button" class="le-mini-btn${d === this.paintDir ? ' is-active' : ''}" data-pdir="${d}">${DIR_NAMES[d]}</button>`
              )
              .join('')}
          </div>
          ${
            this.activeTool === 'wind'
              ? `
            <div class="le-field-label" style="margin-top:6px;">Tryb prądu powietrza</div>
            <div class="le-dir-row">
              <button type="button" class="le-mini-btn${this.windMode === 'push' ? ' is-active' : ''}" data-wmode="push">Push (spycha)</button>
              <button type="button" class="le-mini-btn${this.windMode === 'drain' ? ' is-active' : ''}" data-wmode="drain">Drain (+1 bat.)</button>
            </div>
          `
              : ''
          }
        </div>
      `;
    }

    if (this.activeTool === 'laser') {
      return `
        <div class="le-section le-subpanel">
          <div class="le-field-label">Parametry lasera</div>
          <div class="le-slider-row">
            <label for="le-l-period">Okres (period): <strong>${this.laserPeriod}</strong></label>
            <input id="le-l-period" type="range" min="2" max="8" value="${this.laserPeriod}" />
          </div>
          <div class="le-slider-row">
            <label for="le-l-dur">Aktywny (activeDuration): <strong>${this.laserActiveDur}</strong></label>
            <input id="le-l-dur" type="range" min="1" max="${Math.max(1, this.laserPeriod - 1)}" value="${Math.min(this.laserActiveDur, this.laserPeriod - 1)}" />
          </div>
          <div class="le-slider-row">
            <label for="le-l-phase">Faza (phase): <strong>${this.laserPhase}</strong></label>
            <input id="le-l-phase" type="range" min="0" max="${this.laserPeriod - 1}" value="${this.laserPhase % this.laserPeriod}" />
          </div>
          <div class="le-dir-row">
            <button type="button" class="le-mini-btn${this.laserAxis === 'v' ? ' is-active' : ''}" data-laxis="v">Oś pionowa (V)</button>
            <button type="button" class="le-mini-btn${this.laserAxis === 'h' ? ' is-active' : ''}" data-laxis="h">Oś pozioma (H)</button>
          </div>
        </div>
      `;
    }

    if (this.activeTool === 'package') {
      return `
        <div class="le-section le-subpanel">
          <div class="le-field-label">Typ / waga paczki</div>
          <div class="le-dir-row">
            <button type="button" class="le-mini-btn${this.pkgWeight === 'standard' ? ' is-active' : ''}" data-pweight="standard">Standard</button>
            <button type="button" class="le-mini-btn${this.pkgWeight === 'heavy' ? ' is-active' : ''}" data-pweight="heavy">Ciężka (2x)</button>
            <button type="button" class="le-mini-btn${this.pkgWeight === 'fragile' ? ' is-active' : ''}" data-pweight="fragile">Delikatna</button>
          </div>
        </div>
      `;
    }

    return '';
  }

  private bindModalEvents(): void {
    this.backdrop.querySelector('#le-close')?.addEventListener('click', () => this.close());
    this.backdrop.querySelector('#le-cancel')?.addEventListener('click', () => this.close());

    this.backdrop.querySelector<HTMLInputElement>('#le-title')?.addEventListener('input', (e) => {
      this.draft.title = (e.target as HTMLInputElement).value.trim() || 'Własna misja';
    });

    this.backdrop.querySelector<HTMLInputElement>('#le-w')?.addEventListener('change', (e) => {
      this.resizeGrid(Number((e.target as HTMLInputElement).value), this.draft.height);
      this.render();
    });
    this.backdrop.querySelector<HTMLInputElement>('#le-h')?.addEventListener('change', (e) => {
      this.resizeGrid(this.draft.width, Number((e.target as HTMLInputElement).value));
      this.render();
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTool = btn.dataset.tool as PaintTool;
        this.render();
      });
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-pdir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.paintDir = Number(btn.dataset.pdir) as Direction;
        this.render();
      });
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-wmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.windMode = btn.dataset.wmode as WindMode;
        this.render();
      });
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-laxis]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.laserAxis = btn.dataset.laxis as 'h' | 'v';
        this.render();
      });
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-pweight]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pkgWeight = btn.dataset.pweight as PackageWeight;
        this.render();
      });
    });

    this.backdrop.querySelector<HTMLInputElement>('#le-l-period')?.addEventListener('input', (e) => {
      this.laserPeriod = Number((e.target as HTMLInputElement).value);
      this.laserActiveDur = Math.min(this.laserActiveDur, this.laserPeriod - 1);
      this.render();
    });
    this.backdrop.querySelector<HTMLInputElement>('#le-l-dur')?.addEventListener('input', (e) => {
      this.laserActiveDur = Number((e.target as HTMLInputElement).value);
      this.render();
    });
    this.backdrop.querySelector<HTMLInputElement>('#le-l-phase')?.addEventListener('input', (e) => {
      this.laserPhase = Number((e.target as HTMLInputElement).value);
      this.render();
    });

    this.backdrop.querySelector<HTMLInputElement>('#le-fog')?.addEventListener('change', (e) => {
      this.draft.fogOfWar = (e.target as HTMLInputElement).checked;
    });

    this.backdrop.querySelector<HTMLInputElement>('#le-bat')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.draft.maxBattery = val > 0 ? val : undefined;
      this.render();
    });

    this.backdrop.querySelector<HTMLInputElement>('#le-gate-dur')?.addEventListener('input', (e) => {
      this.gateDuration = Number((e.target as HTMLInputElement).value);
      this.rebuildAutoLinks();
      this.render();
    });

    this.backdrop.querySelector<HTMLSelectElement>('#le-mode-default')?.addEventListener('change', (e) => {
      this.modeDefault = (e.target as HTMLSelectElement).value as GameModeId;
      this.syncDraftModeRules();
      this.render();
    });

    this.backdrop.querySelector<HTMLSelectElement>('#le-mode-fault')?.addEventListener('change', (e) => {
      this.modeFaultPreset = (e.target as HTMLSelectElement).value as FaultPresetId | 'none';
      this.syncDraftModeRules();
      this.render();
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-mduel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.modeDuelKind = btn.dataset.mduel as DuelKind;
        this.syncDraftModeRules();
        this.render();
      });
    });

    this.backdrop.querySelector<HTMLInputElement>('#le-eco-target')?.addEventListener('input', (e) => {
      this.modeEcoTarget = Number((e.target as HTMLInputElement).value);
      this.syncDraftModeRules();
      this.render();
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('.le-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        this.paintCell(Number(cell.dataset.gx), Number(cell.dataset.gy));
      });
    });

    const ioTextarea = this.backdrop.querySelector<HTMLTextAreaElement>('#le-io-text')!;
    ioTextarea.addEventListener('input', () => {
      this.ioBoxValue = ioTextarea.value;
    });

    this.backdrop.querySelector('#le-btn-export')?.addEventListener('click', () => {
      this.syncDraftModeRules();
      this.ioBoxValue = exportLevelJson(this.draft);
      this.statusText = 'Wyeksportowano misję z regułami trybu do formatu JSON poniżej.';
      this.copyToClipboard(this.ioBoxValue);
      this.render();
    });

    this.backdrop.querySelector('#le-btn-share')?.addEventListener('click', () => {
      this.syncDraftModeRules();
      const hash = encodeLevelToHash(this.draft);
      const base =
        typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
      const fullUrl = base && !base.startsWith('null') ? `${base}${hash}` : hash;
      this.ioBoxValue = fullUrl;
      this.statusText = 'Wygenerowano link/kod udostępniania (#level=...) i skopiowano do schowka.';
      this.copyToClipboard(fullUrl);
      this.render();
    });

    this.backdrop.querySelector('#le-btn-import')?.addEventListener('click', () => {
      const raw = ioTextarea.value.trim();
      if (!raw) {
        this.statusText = 'Wklej najpierw JSON misji lub link z #level=... do pola poniżej.';
        this.render();
        return;
      }
      const hashIdx = raw.indexOf('#level=');
      const res =
        hashIdx >= 0
          ? decodeLevelFromHash(raw.slice(hashIdx))
          : raw.startsWith('{')
          ? importLevelJson(raw)
          : decodeLevelFromHash(raw);
      if (!res.ok) {
        this.statusText = `Błąd importu: ${res.error}`;
      } else {
        this.draft = res.level;
        this.modeDefault = this.draft.modeRules?.defaultMode ?? 'campaign';
        this.modeFaultPreset = this.draft.modeRules?.faults?.length ? 'auto' : 'none';
        this.modeDuelKind = this.draft.modeRules?.duelKind ?? 'race';
        this.modeEcoTarget = this.draft.modeRules?.ecoTargetScore ?? 850;
        this.statusText = `Zaimportowano misję: "${res.level.title}" (${res.level.width}x${res.level.height}).`;
      }
      this.render();
    });

    this.backdrop.querySelector('#le-btn-new')?.addEventListener('click', () => {
      this.draft = createDefaultSandboxLevel();
      this.modeDefault = 'campaign';
      this.modeFaultPreset = 'none';
      this.modeDuelKind = 'race';
      this.modeEcoTarget = 850;
      this.statusText = 'Utworzono czystą mapę Sandbox 9x7.';
      this.render();
    });

    this.backdrop.querySelector('#le-apply')?.addEventListener('click', () => {
      const hasGoal = this.draft.grid.some((r) => r.includes('G'));
      if (!hasGoal) {
        this.statusText = 'Dodaj na mapie przynajmniej jedno lądowisko celu (G) przed uruchomieniem!';
        this.render();
        return;
      }
      this.syncDraftModeRules();
      this.close();
      this.callbacks.onApplySandbox(JSON.parse(JSON.stringify(this.draft)) as LevelDef);
    });
  }

  private copyToClipboard(text: string): void {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
    } catch {
      // ignore on file://
    }
  }

  private escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  private escapeAttr(s: string): string {
    return this.escapeHtml(s).replace(/"/g, '&quot;');
  }
}

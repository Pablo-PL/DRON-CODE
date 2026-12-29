import { SimEvent } from '../types';

export interface TimelineCallbacks {
  onStart: () => void;
  onStepBack: () => void;
  onPlayPause: () => void;
  onStepForward: () => void;
  onSeek: (index: number) => void;
  onSpeedChange: (speed: number) => void;
}

const SPEEDS = [0.25, 0.5, 1, 2, 4];

function shortEventLabel(ev: SimEvent): string {
  switch (ev.type) {
    case 'move':
      return 'Ruch';
    case 'turn':
      return 'Obrót';
    case 'pickup':
      return 'Podnieś';
    case 'drop':
      return 'Odłóż';
    case 'activate':
      return 'Przełącznik';
    case 'charge':
      return 'Ładowanie';
    case 'wait':
      return 'Czekaj';
    case 'scan':
      return 'Skan';
    case 'turbo_move':
      return 'Turbo Lot';
    case 'pulse_scan':
      return 'Impuls 3x3';
    case 'magnet_pull':
      return 'Magnes';
    case 'solar_charge':
      return 'Solar';
    case 'wind_push':
      return 'Wiatr';
    case 'gate_close':
      return 'Brama zamk.';
    case 'sensor_fault':
      return 'Awaria czujnika';
    case 'log':
      return 'Log';
    case 'victory':
      return 'Cel G';
    case 'crash':
      return 'Kolizja';
    case 'cargo_damaged':
      return 'Uszkodzenie';
    case 'laser_hit':
      return 'Laser';
    case 'battery_empty':
      return 'RTH 0%';
    case 'incomplete':
      return 'Koniec';
  }
}

function eventPillClass(ev: SimEvent): string {
  if (ev.type === 'victory') return 'is-ok';
  if (ev.type === 'log') return 'is-log';
  if (ev.type === 'sensor_fault') return ev.sensorFault?.mitigated ? 'is-special' : 'is-fault';
  if (ev.type === 'crash' || ev.type === 'laser_hit' || ev.type === 'battery_empty' || ev.type === 'cargo_damaged' || ev.type === 'incomplete') {
    return 'is-err';
  }
  if (ev.actorId === 'rival') return 'is-rival';
  if (
    ev.type === 'pickup' ||
    ev.type === 'drop' ||
    ev.type === 'activate' ||
    ev.type === 'charge' ||
    ev.type === 'scan' ||
    ev.type === 'turbo_move' ||
    ev.type === 'pulse_scan' ||
    ev.type === 'magnet_pull' ||
    ev.type === 'solar_charge' ||
    ev.type === 'wind_push'
  ) {
    return 'is-special';
  }
  return '';
}

const SVG_START = `<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="1.5" y="2" width="1.8" height="8"/><path d="M10.5 2v8L4.2 6l6.3-4z"/></svg>`;
const SVG_BACK = `<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M9.5 2v8L3 6l6.5-4z"/></svg>`;
const SVG_PLAY = `<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2.5 2v8L10 6 2.5 2z"/></svg>`;
const SVG_PAUSE = `<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><rect x="2.2" y="2" width="2.6" height="8"/><rect x="7.2" y="2" width="2.6" height="8"/></svg>`;
const SVG_NEXT = `<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M1.5 2v8L7.8 6 1.5 2z"/><rect x="8.7" y="2" width="1.8" height="8"/></svg>`;

/**
 * Interactive execution timeline scrubber docked cleanly below the 3D viewport.
 * Lets users seek to any turn, inspect print/log markers on the exact turn they fired,
 * step backward/forward, and pick playback speed from 0.25x to 4x.
 */
export class TimelineBar {
  private root: HTMLElement;
  private btnStart: HTMLButtonElement;
  private btnBack: HTMLButtonElement;
  private btnPlay: HTMLButtonElement;
  private btnNext: HTMLButtonElement;
  private speedSelect: HTMLSelectElement;
  private counterEl: HTMLElement;
  private trackEl: HTMLElement;
  private callbacks: TimelineCallbacks;

  private events: SimEvent[] = [];
  private activeIdx = -1;
  private speed = 1;

  constructor(container: HTMLElement, callbacks: TimelineCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('div');
    this.root.id = 'timeline-bar';
    this.root.className = 'timeline-bar';
    this.root.setAttribute('aria-label', 'Oś czasu wykonania programu');

    this.root.innerHTML = `
      <div class="tl-controls">
        <button class="tl-btn" id="tl-start" type="button" title="Wróć na start (T0)" aria-label="Start">${SVG_START}</button>
        <button class="tl-btn" id="tl-back" type="button" title="Krok wstecz (Shift+F10)" aria-label="Krok wstecz">${SVG_BACK}</button>
        <button class="tl-btn is-primary" id="tl-play" type="button" title="Odtwórz / Pauza" aria-label="Odtwórz lub pauza">${SVG_PLAY}</button>
        <button class="tl-btn" id="tl-next" type="button" title="Krok dalej (F10)" aria-label="Krok dalej">${SVG_NEXT}</button>
        <select class="tl-speed" id="tl-speed" aria-label="Prędkość animacji">
          ${SPEEDS.map((s) => `<option value="${s}"${s === 1 ? ' selected' : ''}>${s}x</option>`).join('')}
        </select>
        <span class="tl-counter" id="tl-counter">T0 / 0</span>
      </div>
      <div class="tl-track" id="tl-track" role="list" aria-label="Zdarzenia osi czasu"></div>
    `;

    container.appendChild(this.root);

    this.btnStart = this.root.querySelector('#tl-start')!;
    this.btnBack = this.root.querySelector('#tl-back')!;
    this.btnPlay = this.root.querySelector('#tl-play')!;
    this.btnNext = this.root.querySelector('#tl-next')!;
    this.speedSelect = this.root.querySelector('#tl-speed')!;
    this.counterEl = this.root.querySelector('#tl-counter')!;
    this.trackEl = this.root.querySelector('#tl-track')!;

    this.btnStart.addEventListener('click', () => this.callbacks.onStart());
    this.btnBack.addEventListener('click', () => this.callbacks.onStepBack());
    this.btnPlay.addEventListener('click', () => this.callbacks.onPlayPause());
    this.btnNext.addEventListener('click', () => this.callbacks.onStepForward());
    this.speedSelect.addEventListener('change', () => {
      this.speed = Number(this.speedSelect.value) || 1;
      this.callbacks.onSpeedChange(this.speed);
    });

    this.renderTrack();
    this.updateButtons();
  }

  setEvents(events: SimEvent[], activeIdx = -1): void {
    this.events = events;
    this.activeIdx = activeIdx;
    this.renderTrack();
    this.updateButtons();
  }

  setActiveIndex(idx: number): void {
    this.activeIdx = idx;
    this.syncActivePill();
    this.updateButtons();
  }

  setPlaying(playing: boolean): void {
    this.btnPlay.innerHTML = playing ? SVG_PAUSE : SVG_PLAY;
    this.btnPlay.title = playing ? 'Pauza' : 'Odtwórz';
    this.updateButtons();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.speedSelect.value = String(speed);
  }

  private updateButtons(): void {
    const hasEvents = this.events.length > 0;
    this.btnStart.disabled = !hasEvents || this.activeIdx < 0;
    this.btnBack.disabled = !hasEvents || this.activeIdx < 0;
    this.btnPlay.disabled = !hasEvents;
    this.btnNext.disabled = !hasEvents || this.activeIdx >= this.events.length - 1;

    const currentTurn = this.activeIdx >= 0 && this.events[this.activeIdx] ? this.events[this.activeIdx].turn : 0;
    const totalTurns = this.events.length > 0 ? this.events[this.events.length - 1].turn : 0;
    this.counterEl.textContent = `T${currentTurn} / ${totalTurns}`;
  }

  private renderTrack(): void {
    if (this.events.length === 0) {
      this.trackEl.innerHTML = '<span class="tl-empty">Uruchom kod, aby przeglądać kroki i logi na osi czasu.</span>';
      return;
    }

    const startPill = `
      <button
        type="button"
        class="tl-pill${this.activeIdx === -1 ? ' is-current' : ''}"
        data-tl-idx="-1"
        title="Stan początkowy (Tura 0)"
      >T0</button>
    `;

    const pills = this.events
      .map((ev, idx) => {
        const cls = eventPillClass(ev);
        const current = idx === this.activeIdx ? ' is-current' : '';
        const actorPrefix = ev.actorId === 'rival' ? '[Rywal] ' : '';
        const rcPrefix = ev.overrideTurn !== undefined ? '[RC] ' : '';
        const logDetail = ev.type === 'log' && ev.message ? `: ${ev.message}` : ev.message ? ` — ${ev.message}` : '';
        const title = `${actorPrefix}${rcPrefix}Tura ${ev.turn} (L${ev.line}): ${shortEventLabel(ev)}${logDetail}`;
        const label =
          ev.type === 'log'
            ? `L${ev.turn}`
            : ev.type === 'sensor_fault'
            ? ev.sensorFault?.mitigated
              ? 'FX'
              : 'GL'
            : ev.type === 'turbo_move'
            ? 'TB'
            : ev.type === 'pulse_scan'
            ? 'PS'
            : ev.type === 'magnet_pull'
            ? 'MG'
            : ev.type === 'solar_charge'
            ? 'SL'
            : ev.type === 'victory'
            ? 'OK'
            : ev.type === 'crash' || ev.type === 'laser_hit' || ev.type === 'cargo_damaged'
            ? '!'
            : ev.actorId === 'rival'
            ? `R${ev.turn}`
            : ev.overrideTurn !== undefined
            ? `RC${ev.turn}`
            : `T${ev.turn}`;
        return `
          <button
            type="button"
            class="tl-pill ${cls}${current}"
            data-tl-idx="${idx}"
            title="${this.escapeAttr(title)}"
            role="listitem"
          >${label}</button>
        `;
      })
      .join('');

    this.trackEl.innerHTML = startPill + pills;

    this.trackEl.querySelectorAll<HTMLButtonElement>('.tl-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.tlIdx);
        this.callbacks.onSeek(idx);
      });
    });

    this.syncActivePill();
  }

  private syncActivePill(): void {
    this.trackEl.querySelectorAll<HTMLButtonElement>('.tl-pill').forEach((btn) => {
      const idx = Number(btn.dataset.tlIdx);
      const isCur = idx === this.activeIdx;
      btn.classList.toggle('is-current', isCur);
      if (isCur) {
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  }

  private escapeAttr(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

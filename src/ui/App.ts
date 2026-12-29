import {
  CameraMode,
  ExecutionOptions,
  LanguageId,
  LevelDef,
  RunResult,
  SimEvent,
  UiMode,
  UserProfile,
  WorldSnapshot,
  WorldThemeId,
} from '../types';
import { CAMPAIGN_LEVELS, getLevelById } from '../levels/campaign';
import { createDefaultSandboxLevel, decodeLevelFromHash } from '../levels/customLevel';
import { DroneSimulator, DIR_NAMES } from '../engine/simulator';
import { executeHardcore, executeProgram, getApiSnippets, LANGUAGES, parseProgram } from '../lang';
import { getStarterBlocksJson } from '../lang/blocks';
import { ParseError } from '../lang/ast';
import { DroneScene } from '../scene3d/DroneScene';
import { getWorldTheme, WORLD_THEMES } from '../scene3d/themes';
import { CodeEditor } from './CodeEditor';
import { BlockEditor } from './BlockEditor';
import { TimelineBar } from './TimelineBar';
import { LevelEditorModal } from './LevelEditor';
import { authStorage } from '../auth/storage';
import { soundEngine } from '../audio/soundEngine';

type InfoTab = 'brief' | 'api' | 'hint';
type DebugTab = 'console' | 'vars';

const WORLD_THEME_PREF_KEY = 'dronlab_world_theme_v1';
const UI_MODE_PREF_KEY = 'dronlab_ui_mode_v1';
const CLASSROOM_PREF_KEY = 'dronlab_classroom_v1';

// Clean minimal 14px functional hardware SVG icons
const ICON_PLAY = `<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.8v10.4L13.2 8 4 2.8z"/></svg>`;
const ICON_SUN = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3.1"/><path d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1"/></svg>`;
const ICON_MOON = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.3 9.7A5.6 5.6 0 0 1 6.3 2.7a5.6 5.6 0 1 0 7 7z"/></svg>`;
const ICON_SOUND_ON = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6h2.8L9 3v10L5.3 10H2.5V6z"/><path d="M11.4 5.4a3.6 3.6 0 0 1 0 5.2M13.3 3.6a6.2 6.2 0 0 1 0 8.8"/></svg>`;
const ICON_SOUND_OFF = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6h2.8L9 3v10L5.3 10H2.5V6z"/><path d="M11.5 6l3 4M14.5 6l-3 4"/></svg>`;

function readSavedTheme(): WorldThemeId {
  try {
    const v = window.localStorage?.getItem(WORLD_THEME_PREF_KEY);
    if (v === 'lab' || v === 'logistics' || v === 'rescue' || v === 'eco') return v;
  } catch {
    // ignore
  }
  return 'lab';
}

function readSavedUiMode(): UiMode {
  try {
    const v = window.localStorage?.getItem(UI_MODE_PREF_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // ignore
  }
  return 'light';
}

function readSavedClassroom(): boolean {
  try {
    return window.localStorage?.getItem(CLASSROOM_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export class DronGameApp {
  private root: HTMLElement;
  private user: UserProfile | null = null;
  private currentLevel: LevelDef = CAMPAIGN_LEVELS[0];
  private currentLang: LanguageId = 'python';
  private worldTheme: WorldThemeId = readSavedTheme();
  private uiMode: UiMode = readSavedUiMode();
  private classroomMode = readSavedClassroom();
  private hardcoreMode = false;
  private ghostEnabled = false;
  private cameraMode: CameraMode = 'orbit';
  private sandboxLimitMult = 1;

  private scene!: DroneScene;
  private editor!: CodeEditor;
  private blockEditor!: BlockEditor;
  private timeline!: TimelineBar;
  private levelEditor!: LevelEditorModal;

  private lastRunResult: RunResult | null = null;
  private initialRunSnap: WorldSnapshot | null = null;
  private currentVariables: Record<string, string> = {};
  private lastSnapshot: WorldSnapshot | null = null;
  private isPlaying = false;
  private isPaused = false;
  private speed = 1;
  private authMode: 'login' | 'register' = 'login';
  private activeInfoTab: InfoTab = 'brief';
  private activeDebugTab: DebugTab = 'console';
  private infoCollapsed = false;
  private consoleCollapsed = false;
  private syntaxTimer: number | null = null;

  // Cached DOM references
  private missionBtnEl!: HTMLButtonElement;
  private editorOpenBtnEl!: HTMLButtonElement;
  private classroomBtnEl!: HTMLButtonElement;
  private rankingBtnEl!: HTMLButtonElement;
  private langBtns = new Map<LanguageId, HTMLButtonElement>();
  private soundBtnEl!: HTMLButtonElement;
  private modeBtnEl!: HTMLButtonElement;
  private themeSelectEl!: HTMLSelectElement;
  private ghostBtnEl!: HTMLButtonElement;
  private hardcoreBtnEl!: HTMLButtonElement;
  private userNameEl!: HTMLElement;
  private userStarsEl!: HTMLElement;
  private infoBodyEl!: HTMLElement;
  private infoCollapseBtn!: HTMLButtonElement;
  private hintTabBtn!: HTMLButtonElement;
  private briefSectionEl!: HTMLElement;
  private apiSectionEl!: HTMLElement;
  private hintSectionEl!: HTMLElement;
  private briefChapterEl!: HTMLElement;
  private briefTargetsEl!: HTMLElement;
  private briefDescEl!: HTMLElement;
  private briefRubricEl!: HTMLElement;
  private hintTextEl!: HTMLElement;
  private fileLabelEl!: HTMLElement;
  private syntaxStatusEl!: HTMLElement;
  private consolePanelEl!: HTMLElement;
  private consoleBodyEl!: HTMLElement;
  private varsBodyEl!: HTMLElement;
  private consoleToggleBtn!: HTMLButtonElement;
  private runBtnEl!: HTMLButtonElement;
  private pauseBtnEl!: HTMLButtonElement;
  private stepBtnEl!: HTMLButtonElement;
  private hudPosEl!: HTMLElement;
  private hudStepsEl!: HTMLElement;
  private hudEnergyEl!: HTMLElement;
  private hudBatteryItemEl!: HTMLElement;
  private hudBatteryTextEl!: HTMLElement;
  private hudBatteryFillEl!: HTMLElement;
  private hudCargoItemEl!: HTMLElement;
  private hudCargoLabelEl!: HTMLElement;
  private hudCargoTextEl!: HTMLElement;
  private hudScanItemEl!: HTMLElement;
  private hudScanTextEl!: HTMLElement;
  private hudGateItemEl!: HTMLElement;
  private hudGateTextEl!: HTMLElement;
  private webglNoticeEl!: HTMLElement;
  private outcomeDockEl!: HTMLElement;
  private campaignBackdropEl!: HTMLElement;
  private campaignBodyEl!: HTMLElement;
  private rankingBackdropEl!: HTMLElement;
  private rankingBodyEl!: HTMLElement;
  private authOverlayEl!: HTMLElement;
  private authErrorEl!: HTMLElement;
  private authUsernameInput!: HTMLInputElement;
  private authPasswordInput!: HTMLInputElement;
  private authSubmitBtn!: HTMLButtonElement;
  private authTabLogin!: HTMLButtonElement;
  private authTabRegister!: HTMLButtonElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.applyAppearanceAttrs();
    this.renderShell();
    this.initSceneAndEditors();
    this.bindUIEvents();
    this.syncSoundButton();
    this.syncModeButton();
    this.syncThemeUI();
    this.syncClassroomUI();
    this.syncHardcoreUI();
    this.syncCameraUI();

    const sharedFromHash = this.tryReadHashLevel();
    const existing = authStorage.getCurrentUser();
    if (existing) {
      this.onAuthenticated(existing, sharedFromHash ?? undefined);
    } else {
      this.loadLevel(sharedFromHash ?? CAMPAIGN_LEVELS[0]);
      this.openAuthOverlay(true);
    }

    window.addEventListener('hashchange', () => {
      const nextShared = this.tryReadHashLevel();
      if (nextShared) {
        this.loadLevel(nextShared);
      }
    });
  }

  private tryReadHashLevel(): LevelDef | null {
    if (typeof window === 'undefined') return null;
    const h = window.location.hash;
    if (!h || !h.startsWith('#level=')) return null;
    const res = decodeLevelFromHash(h);
    return res.ok ? res.level : null;
  }

  private applyAppearanceAttrs(): void {
    document.documentElement.dataset.uiMode = this.uiMode;
    document.documentElement.dataset.worldTheme = this.worldTheme;
  }

  private renderShell(): void {
    this.root.innerHTML = `
      <header class="topbar">
        <div class="topbar-group">
          <h1 class="brand-title">DronLab</h1>
          <span class="topbar-sep" aria-hidden="true"></span>
          <button id="btn-mission-picker" class="mission-picker-btn" type="button" title="Wybierz misję z kampanii (6 rozdziałów)">
            <span class="mission-num" id="topbar-level-num">1.1</span>
            <span class="mission-name" id="topbar-level-name">Pierwszy Start</span>
            <span class="mission-caret" aria-hidden="true">▾</span>
          </button>
          <button id="btn-open-editor" class="btn-subtle" type="button" title="Kreator map i tryb Sandbox">Edytor</button>
        </div>

        <nav class="lang-switcher" aria-label="Wybór języka programowania">
          ${LANGUAGES.map((l) => {
            const label = l.id === 'javascript' ? 'JS' : l.label;
            return `<button id="lang-btn-${l.id}" class="lang-btn" data-lang="${l.id}" type="button">${label}</button>`;
          }).join('')}
        </nav>

        <div class="topbar-group topbar-user">
          <button id="btn-classroom-mode" class="btn-subtle" type="button" title="Tryb Lekcja / Klasa: ukrywa podpowiedzi i pokazuje kryteria oceny">Klasa</button>
          <button id="btn-ranking-modal" class="btn-subtle" type="button" title="Code Golf, ranking lokalny oraz eksport/import zapisu">Ranking</button>
          <button id="btn-ui-mode" class="btn-subtle btn-with-icon" type="button" title="Przełącz motyw jasny i ciemny"></button>
          <button id="btn-sound-toggle" class="btn-subtle btn-with-icon" type="button" title="Włącz lub wycisz dźwięk drona"></button>
          <span class="topbar-sep" aria-hidden="true"></span>
          <span class="user-stars" id="user-stars-total" title="Zdobyte gwiazdki">★ 0/${CAMPAIGN_LEVELS.length * 3}</span>
          <span class="user-name" id="user-display-name">Gość</span>
          <button id="btn-logout" class="btn-subtle" type="button">Wyloguj</button>
        </div>
      </header>

      <main class="workspace" id="workspace">
        <section class="pane-left" id="pane-left" aria-label="Edytor kodu i opis misji">
          <div class="info-panel" id="info-panel">
            <div class="info-tabs-bar">
              <div class="info-tabs" role="tablist">
                <button class="info-tab is-active" data-info-tab="brief" role="tab" type="button">Zadanie</button>
                <button class="info-tab" data-info-tab="api" role="tab" type="button">Komendy</button>
                <button class="info-tab" id="tab-btn-hint" data-info-tab="hint" role="tab" type="button">Podpowiedź</button>
              </div>
              <div class="info-tabs-right">
                <span class="syntax-status" id="syntax-status"></span>
                <span class="file-indicator" id="editor-file-label">mission_1_1.py</span>
                <button id="btn-toggle-info" class="btn-icon-text" type="button" title="Zwiń lub rozwiń panel opisu">Zwiń</button>
              </div>
            </div>

            <div class="info-body" id="info-body">
              <div class="info-pane is-active" id="info-pane-brief">
                <div class="brief-meta">
                  <span class="brief-chapter" id="brief-chapter">Rozdział 1: Podstawy Lotu</span>
                  <div class="brief-targets" id="brief-targets"></div>
                </div>
                <p class="brief-desc" id="brief-desc"></p>
                <div class="classroom-rubric" id="brief-rubric" style="display:none;"></div>
              </div>

              <div class="info-pane" id="info-pane-api"></div>

              <div class="info-pane" id="info-pane-hint">
                <p class="hint-text" id="hint-text"></p>
              </div>
            </div>
          </div>

          <div class="editor-host" id="editor-host"></div>

          <div class="exec-bar">
            <div class="exec-actions">
              <button id="btn-run" class="btn-primary btn-with-icon" type="button" title="Uruchom (Ctrl+Enter)">${ICON_PLAY}<span>Uruchom</span></button>
              <button id="btn-step" class="btn-outline" type="button" title="Jeden krok dalej (F10)">Krok</button>
              <button id="btn-pause" class="btn-outline" type="button" disabled>Pauza</button>
              <button id="btn-reset-sim" class="btn-outline" type="button">Reset</button>
            </div>
            <div class="exec-right">
              <button id="btn-hardcore-mode" class="toggle-chip" type="button" title="Tryb Hardcore: uruchamia kod na 3 deterministycznych wariantach faz laserów i bram">Hardcore</button>
              <button id="btn-reset-code" class="btn-subtle" type="button" title="Przywróć szablon startowy">Szablon</button>
            </div>
          </div>

          <div class="console-panel" id="console-panel">
            <div class="console-header">
              <div class="debug-tabs">
                <button id="btn-toggle-console" class="console-toggle" type="button">Debugger ▾</button>
                <button class="debug-tab is-active" data-debug-tab="console" type="button">Konsola</button>
                <button class="debug-tab" data-debug-tab="vars" type="button">Zmienne i czujniki</button>
              </div>
              <button id="btn-clear-console" class="btn-link" type="button">Wyczyść</button>
            </div>
            <div class="console-body" id="console-body"></div>
            <div class="vars-body" id="vars-body" style="display:none;"></div>
          </div>
        </section>

        <div class="splitter" id="workspace-splitter" role="separator" aria-orientation="vertical" title="Przeciągnij, aby zmienić proporcję okien"></div>

        <section class="pane-right" aria-label="Podgląd 3D komory testowej">
          <div class="viewport-bar">
            <div class="telemetry-strip">
              <div class="telemetry-item" title="Współrzędne (x, y) i kierunek lotu">
                <span class="telemetry-key">Poz</span>
                <strong id="hud-pos">(1,1) E</strong>
              </div>
              <div class="telemetry-item">
                <span class="telemetry-key">Kroki</span>
                <strong id="hud-steps">0</strong>
              </div>
              <div class="telemetry-item" title="Łączne zużycie energii">
                <span class="telemetry-key">Energia</span>
                <strong id="hud-energy">0</strong>
              </div>
              <div class="telemetry-item" id="hud-battery-item">
                <span class="telemetry-key">Bateria</span>
                <div class="battery-bar"><div class="battery-fill" id="hud-battery-fill" style="width:100%"></div></div>
                <strong id="hud-battery-text">100%</strong>
              </div>
              <div class="telemetry-item" id="hud-cargo-item" style="display:none;">
                <span class="telemetry-key" id="hud-cargo-label">Ładunek</span>
                <strong id="hud-cargo-text">0/0</strong>
              </div>
              <div class="telemetry-item" id="hud-scan-item" style="display:none;">
                <span class="telemetry-key">Zwiad</span>
                <strong id="hud-scan-text">0/0</strong>
              </div>
              <div class="telemetry-item" id="hud-gate-item" style="display:none;">
                <span class="telemetry-key">Brama</span>
                <strong id="hud-gate-text">0t</strong>
              </div>
            </div>

            <div class="camera-controls">
              <div class="cam-mode-group" role="group" aria-label="Tryb kamery 3D">
                <button class="cam-mode-btn is-active" data-cam-mode="orbit" type="button" title="Widok orbitalny 3D">Orbit</button>
                <button class="cam-mode-btn" data-cam-mode="topdown" type="button" title="Widok taktyczny z góry 2D">2D</button>
                <button class="cam-mode-btn" data-cam-mode="follow" type="button" title="Kamera podążająca za dronem">Follow</button>
                <button class="cam-mode-btn" data-cam-mode="fpv" type="button" title="Widok z kamery przedniej drona (FPV)">FPV</button>
              </div>
              <button id="btn-ghost-toggle" class="toggle-chip" type="button" title="Pokaż Ducha najlepszego przejazdu w 3D">Duch</button>
              <label class="theme-picker-wrap" for="select-world-theme">
                <span class="theme-picker-label">Temat</span>
                <select id="select-world-theme" class="theme-select" aria-label="Wybierz temat 3D">
                  ${WORLD_THEMES.map((t) => `<option value="${t.id}">${t.label}</option>`).join('')}
                </select>
              </label>
              <button id="btn-zoom-out" class="btn-cam-sq" type="button" title="Oddal kamerę" aria-label="Oddal kamerę">−</button>
              <button id="btn-zoom-in" class="btn-cam-sq" type="button" title="Przybliż kamerę" aria-label="Przybliż kamerę">+</button>
              <button id="btn-reset-camera" class="btn-subtle" type="button">Reset</button>
            </div>
          </div>

          <div class="viewport-stage">
            <div class="viewport-canvas" id="viewport-3d"></div>
            <div class="webgl-lost-notice" id="webgl-lost-notice" role="alert" style="display:none;">
              Utracono kontekst graficzny WebGL — trwa przywracanie sceny 3D...
            </div>
          </div>

          <div id="timeline-host"></div>

          <div class="outcome-dock" id="outcome-banner" role="status"></div>
        </section>
      </main>

      <div class="modal-backdrop" id="campaign-backdrop">
        <div class="campaign-modal" role="dialog" aria-modal="true" aria-label="Wybór misji">
          <div class="modal-head">
            <h2>Kampania: 6 rozdziałów (${CAMPAIGN_LEVELS.length} misji) + Sandbox</h2>
            <button id="btn-close-campaign" class="modal-close" type="button" aria-label="Zamknij">×</button>
          </div>
          <div class="campaign-body" id="campaign-body"></div>
        </div>
      </div>

      <div class="modal-backdrop" id="ranking-backdrop">
        <div class="campaign-modal" role="dialog" aria-modal="true" aria-label="Code Golf Ranking i Zapis Postępów">
          <div class="modal-head">
            <h2>Code Golf Ranking i Kopia Zapisu</h2>
            <button id="btn-close-ranking" class="modal-close" type="button" aria-label="Zamknij">×</button>
          </div>
          <div class="campaign-body" id="ranking-body"></div>
        </div>
      </div>

      <div class="auth-overlay" id="auth-overlay">
        <div class="auth-card" role="dialog" aria-modal="true" aria-label="Logowanie do DronLab">
          <div class="auth-head">
            <h2>DronLab</h2>
            <p class="auth-sub">Zaloguj się lub utwórz lokalne konto, aby zapisywać postęp misji, rekordy Code Golf i swój kod.</p>
          </div>

          <div class="auth-tabs">
            <button id="auth-tab-login" class="auth-tab is-active" type="button">Zaloguj się</button>
            <button id="auth-tab-register" class="auth-tab" type="button">Nowe konto</button>
          </div>

          <form id="auth-form">
            <div class="form-field">
              <label for="auth-username">Login</label>
              <input id="auth-username" type="text" autocomplete="username" placeholder="np. pablo" required />
            </div>
            <div class="form-field">
              <label for="auth-password">Hasło</label>
              <input id="auth-password" type="password" autocomplete="current-password" placeholder="Minimum 4 znaki" required />
            </div>
            <p class="auth-error" id="auth-error"></p>
            <button id="auth-submit" class="btn-primary auth-submit" type="submit">Zaloguj się</button>
          </form>

          <div class="auth-footer">
            <span>Zapis lokalny (HTML)</span>
            <button id="btn-demo-login" class="btn-link" type="button">Wejdź na konto demo (pilot)</button>
          </div>
        </div>
      </div>
    `;

    this.missionBtnEl = this.root.querySelector('#btn-mission-picker')!;
    this.editorOpenBtnEl = this.root.querySelector('#btn-open-editor')!;
    this.classroomBtnEl = this.root.querySelector('#btn-classroom-mode')!;
    this.rankingBtnEl = this.root.querySelector('#btn-ranking-modal')!;
    for (const l of LANGUAGES) {
      this.langBtns.set(l.id, this.root.querySelector(`#lang-btn-${l.id}`)!);
    }
    this.soundBtnEl = this.root.querySelector('#btn-sound-toggle')!;
    this.modeBtnEl = this.root.querySelector('#btn-ui-mode')!;
    this.themeSelectEl = this.root.querySelector('#select-world-theme')!;
    this.ghostBtnEl = this.root.querySelector('#btn-ghost-toggle')!;
    this.hardcoreBtnEl = this.root.querySelector('#btn-hardcore-mode')!;
    this.userNameEl = this.root.querySelector('#user-display-name')!;
    this.userStarsEl = this.root.querySelector('#user-stars-total')!;
    this.infoBodyEl = this.root.querySelector('#info-body')!;
    this.infoCollapseBtn = this.root.querySelector('#btn-toggle-info')!;
    this.hintTabBtn = this.root.querySelector('#tab-btn-hint')!;
    this.briefSectionEl = this.root.querySelector('#info-pane-brief')!;
    this.apiSectionEl = this.root.querySelector('#info-pane-api')!;
    this.hintSectionEl = this.root.querySelector('#info-pane-hint')!;
    this.briefChapterEl = this.root.querySelector('#brief-chapter')!;
    this.briefTargetsEl = this.root.querySelector('#brief-targets')!;
    this.briefDescEl = this.root.querySelector('#brief-desc')!;
    this.briefRubricEl = this.root.querySelector('#brief-rubric')!;
    this.hintTextEl = this.root.querySelector('#hint-text')!;
    this.fileLabelEl = this.root.querySelector('#editor-file-label')!;
    this.syntaxStatusEl = this.root.querySelector('#syntax-status')!;
    this.consolePanelEl = this.root.querySelector('#console-panel')!;
    this.consoleBodyEl = this.root.querySelector('#console-body')!;
    this.varsBodyEl = this.root.querySelector('#vars-body')!;
    this.consoleToggleBtn = this.root.querySelector('#btn-toggle-console')!;
    this.runBtnEl = this.root.querySelector('#btn-run')!;
    this.pauseBtnEl = this.root.querySelector('#btn-pause')!;
    this.stepBtnEl = this.root.querySelector('#btn-step')!;
    this.hudPosEl = this.root.querySelector('#hud-pos')!;
    this.hudStepsEl = this.root.querySelector('#hud-steps')!;
    this.hudEnergyEl = this.root.querySelector('#hud-energy')!;
    this.hudBatteryItemEl = this.root.querySelector('#hud-battery-item')!;
    this.hudBatteryTextEl = this.root.querySelector('#hud-battery-text')!;
    this.hudBatteryFillEl = this.root.querySelector('#hud-battery-fill')!;
    this.hudCargoItemEl = this.root.querySelector('#hud-cargo-item')!;
    this.hudCargoLabelEl = this.root.querySelector('#hud-cargo-label')!;
    this.hudCargoTextEl = this.root.querySelector('#hud-cargo-text')!;
    this.hudScanItemEl = this.root.querySelector('#hud-scan-item')!;
    this.hudScanTextEl = this.root.querySelector('#hud-scan-text')!;
    this.hudGateItemEl = this.root.querySelector('#hud-gate-item')!;
    this.hudGateTextEl = this.root.querySelector('#hud-gate-text')!;
    this.webglNoticeEl = this.root.querySelector('#webgl-lost-notice')!;
    this.outcomeDockEl = this.root.querySelector('#outcome-banner')!;
    this.campaignBackdropEl = this.root.querySelector('#campaign-backdrop')!;
    this.campaignBodyEl = this.root.querySelector('#campaign-body')!;
    this.rankingBackdropEl = this.root.querySelector('#ranking-backdrop')!;
    this.rankingBodyEl = this.root.querySelector('#ranking-body')!;
    this.authOverlayEl = this.root.querySelector('#auth-overlay')!;
    this.authErrorEl = this.root.querySelector('#auth-error')!;
    this.authUsernameInput = this.root.querySelector('#auth-username')!;
    this.authPasswordInput = this.root.querySelector('#auth-password')!;
    this.authSubmitBtn = this.root.querySelector('#auth-submit')!;
    this.authTabLogin = this.root.querySelector('#auth-tab-login')!;
    this.authTabRegister = this.root.querySelector('#auth-tab-register')!;
  }

  private initSceneAndEditors(): void {
    const viewport = this.root.querySelector<HTMLElement>('#viewport-3d')!;
    this.scene = new DroneScene(viewport, {
      onEventStart: (ev, idx) => this.handleSimEventStart(ev, idx),
      onSnapshot: (snap) => this.updateHud(snap),
      onPlaybackEnd: () => this.handlePlaybackComplete(),
      onContextLostChange: (lost) => {
        this.webglNoticeEl.style.display = lost ? 'flex' : 'none';
      },
    });
    this.scene.setAppearance(this.worldTheme, this.uiMode);

    const timelineHost = this.root.querySelector<HTMLElement>('#timeline-host')!;
    this.timeline = new TimelineBar(timelineHost, {
      onStart: () => this.seekToTimelineIndex(-1),
      onStepBack: () => this.handleStepBackward(),
      onPlayPause: () => this.handleTimelinePlayPause(),
      onStepForward: () => this.handleStep(),
      onSeek: (idx) => this.seekToTimelineIndex(idx),
      onSpeedChange: (spd) => {
        this.speed = spd;
        this.scene.setSpeed(spd);
      },
    });

    this.levelEditor = new LevelEditorModal(this.root, {
      onApplySandbox: (level) => {
        this.loadLevel(level);
        this.appendConsole('info', `Załadowano własną mapę Sandbox: ${level.title} (${level.width}x${level.height}).`);
      },
    });

    const editorHost = this.root.querySelector<HTMLElement>('#editor-host')!;
    this.editor = new CodeEditor(editorHost, {
      onChange: (code) => {
        if (this.user && this.currentLang !== 'blocks') {
          authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, code);
        }
        this.scheduleSyntaxCheck();
      },
      onRunShortcut: () => this.runMission(false),
      onStepForward: () => this.handleStep(),
      onStepBackward: () => this.handleStepBackward(),
    });

    this.blockEditor = new BlockEditor(editorHost, {
      onChange: (serialized) => {
        if (this.user) {
          authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, 'blocks', serialized);
        }
      },
      onSnapSound: () => soundEngine.playBlockSnap(),
    });
    this.blockEditor.setVisible(false);
  }

  private bindUIEvents(): void {
    for (const [langId, btn] of this.langBtns) {
      btn.addEventListener('click', () => this.selectLanguage(langId));
    }

    this.soundBtnEl.addEventListener('click', () => {
      soundEngine.toggle();
      this.syncSoundButton();
    });

    this.modeBtnEl.addEventListener('click', () => {
      this.uiMode = this.uiMode === 'light' ? 'dark' : 'light';
      try {
        window.localStorage?.setItem(UI_MODE_PREF_KEY, this.uiMode);
      } catch {
        // ignore
      }
      this.applyAppearanceAttrs();
      this.syncModeButton();
      this.scene.setAppearance(this.worldTheme, this.uiMode);
      soundEngine.playUiClick();
    });

    this.themeSelectEl.addEventListener('change', () => {
      this.worldTheme = this.themeSelectEl.value as WorldThemeId;
      try {
        window.localStorage?.setItem(WORLD_THEME_PREF_KEY, this.worldTheme);
      } catch {
        // ignore
      }
      this.applyAppearanceAttrs();
      this.syncThemeUI();
      this.scene.setAppearance(this.worldTheme, this.uiMode);
      soundEngine.playUiClick();
    });

    // Classroom ("Lekcja / Klasa") toggle
    this.classroomBtnEl.addEventListener('click', () => {
      this.classroomMode = !this.classroomMode;
      try {
        window.localStorage?.setItem(CLASSROOM_PREF_KEY, this.classroomMode ? '1' : '0');
      } catch {
        // ignore
      }
      this.syncClassroomUI();
      soundEngine.playUiClick();
    });

    // Hardcore 3-variant mode toggle
    this.hardcoreBtnEl.addEventListener('click', () => {
      this.hardcoreMode = !this.hardcoreMode;
      this.syncHardcoreUI();
      soundEngine.playUiClick();
    });

    // Ghost 3D replay toggle
    this.ghostBtnEl.addEventListener('click', () => {
      this.ghostEnabled = !this.ghostEnabled;
      this.syncGhostTrace();
      soundEngine.playUiClick();
    });

    // 4 Camera Modes
    this.root.querySelectorAll<HTMLButtonElement>('[data-cam-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.camMode as CameraMode;
        this.cameraMode = mode;
        this.scene.setCameraMode(mode);
        this.syncCameraUI();
        soundEngine.playUiClick();
      });
    });

    // Level Editor / Sandbox button
    this.editorOpenBtnEl.addEventListener('click', () => {
      this.levelEditor.open(this.currentLevel.isCustom ? this.currentLevel : undefined);
      soundEngine.playUiClick();
    });

    // Code Golf Ranking & Save I/O modal
    this.rankingBtnEl.addEventListener('click', () => {
      this.renderRankingModal();
      this.rankingBackdropEl.classList.add('is-open');
      soundEngine.playUiClick();
    });
    this.root.querySelector('#btn-close-ranking')!.addEventListener('click', () => {
      this.rankingBackdropEl.classList.remove('is-open');
    });
    this.rankingBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.rankingBackdropEl) {
        this.rankingBackdropEl.classList.remove('is-open');
      }
    });

    // Tabbed Brief / API / Hint panel
    this.root.querySelectorAll<HTMLButtonElement>('[data-info-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.infoTab as InfoTab;
        if (this.activeInfoTab === tab && !this.infoCollapsed) {
          this.setInfoCollapsed(true);
          return;
        }
        if (this.infoCollapsed) {
          this.setInfoCollapsed(false);
        }
        this.selectInfoTab(tab);
      });
    });

    this.infoCollapseBtn.addEventListener('click', () => {
      this.setInfoCollapsed(!this.infoCollapsed);
    });

    // Debugger Console / Variables tabs
    this.consoleToggleBtn.addEventListener('click', () => {
      this.consoleCollapsed = !this.consoleCollapsed;
      this.consolePanelEl.classList.toggle('is-collapsed', this.consoleCollapsed);
      this.consoleToggleBtn.textContent = this.consoleCollapsed ? 'Debugger ▸' : 'Debugger ▾';
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-debug-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectDebugTab(btn.dataset.debugTab as DebugTab);
        if (this.consoleCollapsed) {
          this.consoleCollapsed = false;
          this.consolePanelEl.classList.remove('is-collapsed');
          this.consoleToggleBtn.textContent = 'Debugger ▾';
        }
      });
    });

    // Execution controls
    this.runBtnEl.addEventListener('click', () => this.runMission(false));
    this.pauseBtnEl.addEventListener('click', () => this.togglePause());
    this.stepBtnEl.addEventListener('click', () => this.handleStep());
    this.root.querySelector('#btn-reset-sim')!.addEventListener('click', () => this.resetSimulation());

    // Camera zoom / reset
    this.root.querySelector('#btn-reset-camera')!.addEventListener('click', () => this.scene.resetCamera());
    this.root.querySelector('#btn-zoom-in')!.addEventListener('click', () => this.scene.zoomBy(0.84));
    this.root.querySelector('#btn-zoom-out')!.addEventListener('click', () => this.scene.zoomBy(1.18));

    // Reset code/blocks to template
    this.root.querySelector('#btn-reset-code')!.addEventListener('click', () => {
      const template = this.getStarterSource(this.currentLevel, this.currentLang);
      this.setActiveEditorValue(template);
      if (this.user) {
        authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, template);
      }
      this.resetSimulation();
      this.scheduleSyntaxCheck();
    });

    this.root.querySelector('#btn-clear-console')!.addEventListener('click', () => {
      this.consoleBodyEl.innerHTML = '';
    });

    // Campaign modal
    this.missionBtnEl.addEventListener('click', () => {
      this.renderCampaignModal();
      this.campaignBackdropEl.classList.add('is-open');
    });
    this.root.querySelector('#btn-close-campaign')!.addEventListener('click', () => {
      this.campaignBackdropEl.classList.remove('is-open');
    });
    this.campaignBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.campaignBackdropEl) {
        this.campaignBackdropEl.classList.remove('is-open');
      }
    });

    // Auth modal
    this.authTabLogin.addEventListener('click', () => this.setAuthMode('login'));
    this.authTabRegister.addEventListener('click', () => this.setAuthMode('register'));

    this.root.querySelector('#auth-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitAuth();
    });

    this.root.querySelector('#btn-demo-login')!.addEventListener('click', () => {
      const res = authStorage.login('pilot', 'pilot123');
      if (res.ok) this.onAuthenticated(res.profile);
    });

    this.root.querySelector('#btn-logout')!.addEventListener('click', () => {
      soundEngine.stopRotor();
      authStorage.logout();
      this.user = null;
      this.updateUserHeader();
      this.openAuthOverlay(true);
    });

    // Global keyboard shortcuts (F10 step, Shift+F10 back, Esc close modals)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.campaignBackdropEl.classList.remove('is-open');
        this.rankingBackdropEl.classList.remove('is-open');
        this.levelEditor.close();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'F10') {
        e.preventDefault();
        if (e.shiftKey) this.handleStepBackward();
        else this.handleStep();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.runMission(false);
      }
    });

    // Resizable vertical splitter on desktop
    const splitter = this.root.querySelector<HTMLElement>('#workspace-splitter')!;
    const paneLeft = this.root.querySelector<HTMLElement>('#pane-left')!;
    let dragging = false;
    splitter.addEventListener('mousedown', () => {
      dragging = true;
      splitter.classList.add('is-dragging');
      document.body.style.userSelect = 'none';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const pct = Math.min(60, Math.max(30, (e.clientX / window.innerWidth) * 100));
      paneLeft.style.width = `${pct}%`;
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('is-dragging');
      document.body.style.userSelect = '';
    });
  }

  private syncSoundButton(): void {
    const on = soundEngine.isEnabled();
    this.soundBtnEl.innerHTML = `${on ? ICON_SOUND_ON : ICON_SOUND_OFF}<span>${on ? 'Dźwięk' : 'Cisza'}</span>`;
    this.soundBtnEl.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  private syncModeButton(): void {
    const isDark = this.uiMode === 'dark';
    this.modeBtnEl.innerHTML = `${isDark ? ICON_SUN : ICON_MOON}<span>${isDark ? 'Jasny' : 'Ciemny'}</span>`;
    this.modeBtnEl.setAttribute('aria-pressed', isDark ? 'true' : 'false');
  }

  private syncThemeUI(): void {
    this.themeSelectEl.value = this.worldTheme;
    const theme = getWorldTheme(this.worldTheme);
    this.hudCargoLabelEl.textContent = theme.cargoLabel;
  }

  private syncClassroomUI(): void {
    this.classroomBtnEl.classList.toggle('is-active-chip', this.classroomMode);
    this.classroomBtnEl.setAttribute('aria-pressed', this.classroomMode ? 'true' : 'false');
    this.hintTabBtn.style.display = this.classroomMode ? 'none' : '';
    if (this.classroomMode && this.activeInfoTab === 'hint') {
      this.selectInfoTab('brief');
    }
    this.renderRubric();
  }

  private syncHardcoreUI(): void {
    this.hardcoreBtnEl.classList.toggle('is-active', this.hardcoreMode);
    this.hardcoreBtnEl.setAttribute('aria-pressed', this.hardcoreMode ? 'true' : 'false');
    this.hardcoreBtnEl.textContent = this.hardcoreMode ? 'Hardcore: ON' : 'Hardcore';
  }

  private syncCameraUI(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-cam-mode]').forEach((btn) => {
      const isAct = btn.dataset.camMode === this.cameraMode;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
  }

  private syncGhostTrace(): void {
    const prog = this.user?.progress[this.currentLevel.id];
    const hasGhost = Boolean(prog?.bestGhost && prog.bestGhost.length > 0);
    this.ghostBtnEl.disabled = !hasGhost;
    if (!hasGhost) this.ghostEnabled = false;
    this.ghostBtnEl.classList.toggle('is-active', this.ghostEnabled && hasGhost);
    this.ghostBtnEl.setAttribute('aria-pressed', this.ghostEnabled && hasGhost ? 'true' : 'false');
    this.ghostBtnEl.title = hasGhost
      ? 'Pokaż / ukryj Ducha najlepszego przejazdu 3D'
      : 'Ukończ misję, aby nagrać Ducha najlepszego przejazdu';
    this.scene.setGhostTrace(prog?.bestGhost ?? [], this.ghostEnabled && hasGhost);
  }

  private renderRubric(): void {
    if (!this.classroomMode) {
      this.briefRubricEl.style.display = 'none';
      return;
    }
    const unit = this.currentLang === 'blocks' ? 'klocków' : 'linii';
    this.briefRubricEl.style.display = 'block';
    this.briefRubricEl.innerHTML = `
      <div class="rubric-title">Tryb Lekcja / Klasa — Kryteria oceniania (podpowiedzi ukryte)</div>
      <div class="rubric-grid">
        <span>★ Poprawne ukończenie celu</span>
        <span>★★ ≤ ${this.currentLevel.stars.maxSteps} kroków</span>
        <span>★★★ ≤ ${this.currentLevel.stars.maxLines} ${unit}</span>
        <span>Hardcore: 3 warianty faz</span>
      </div>
    `;
  }

  private getStarterSource(level: LevelDef, lang: LanguageId): string {
    if (lang === 'blocks') {
      return getStarterBlocksJson(level.id);
    }
    return level.starterCode[lang];
  }

  private getActiveEditorValue(): string {
    return this.currentLang === 'blocks' ? this.blockEditor.getValue() : this.editor.getValue();
  }

  private setActiveEditorValue(val: string): void {
    if (this.currentLang === 'blocks') {
      this.blockEditor.setValue(val);
    } else {
      this.editor.setValue(val);
    }
  }

  private setActiveEditorLine(line: number | null): void {
    if (this.currentLang === 'blocks') {
      this.blockEditor.setActiveLine(line);
    } else {
      this.editor.setActiveLine(line);
    }
  }

  private setActiveEditorErrorLine(line: number | null): void {
    if (this.currentLang === 'blocks') {
      this.blockEditor.setErrorLine(line);
    } else {
      this.editor.setErrorLine(line);
    }
  }

  private scheduleSyntaxCheck(): void {
    if (this.syntaxTimer !== null) {
      window.clearTimeout(this.syntaxTimer);
    }
    if (this.currentLang === 'blocks') {
      this.syntaxStatusEl.textContent = '';
      this.syntaxStatusEl.className = 'syntax-status';
      return;
    }
    this.syntaxTimer = window.setTimeout(() => {
      const code = this.editor.getValue();
      if (!code.trim()) {
        this.syntaxStatusEl.textContent = '';
        this.syntaxStatusEl.className = 'syntax-status';
        return;
      }
      try {
        parseProgram(this.currentLang, code);
        this.syntaxStatusEl.textContent = 'Składnia OK';
        this.syntaxStatusEl.className = 'syntax-status is-ok';
        this.syntaxStatusEl.title = 'Brak błędów składniowych';
      } catch (err) {
        const line = err instanceof ParseError ? err.line : 1;
        const msg = err instanceof Error ? err.message : 'Błąd składni';
        this.syntaxStatusEl.textContent = `Błąd w linii ${line}`;
        this.syntaxStatusEl.className = 'syntax-status is-err';
        this.syntaxStatusEl.title = msg;
      }
    }, 320);
  }

  private selectInfoTab(tab: InfoTab): void {
    if (this.classroomMode && tab === 'hint') return;
    this.activeInfoTab = tab;
    this.root.querySelectorAll<HTMLButtonElement>('[data-info-tab]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.infoTab === tab);
    });
    this.briefSectionEl.classList.toggle('is-active', tab === 'brief');
    this.apiSectionEl.classList.toggle('is-active', tab === 'api');
    this.hintSectionEl.classList.toggle('is-active', tab === 'hint');
  }

  private selectDebugTab(tab: DebugTab): void {
    this.activeDebugTab = tab;
    this.root.querySelectorAll<HTMLButtonElement>('[data-debug-tab]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.debugTab === tab);
    });
    this.consoleBodyEl.style.display = tab === 'console' ? '' : 'none';
    this.varsBodyEl.style.display = tab === 'vars' ? '' : 'none';
    if (tab === 'vars') {
      this.renderVariablesInspector();
    }
  }

  private setInfoCollapsed(collapsed: boolean): void {
    this.infoCollapsed = collapsed;
    this.infoBodyEl.style.display = collapsed ? 'none' : '';
    this.infoCollapseBtn.textContent = collapsed ? 'Rozwiń' : 'Zwiń';
  }

  // --- Auth Flow ---

  private setAuthMode(mode: 'login' | 'register'): void {
    this.authMode = mode;
    this.authTabLogin.classList.toggle('is-active', mode === 'login');
    this.authTabRegister.classList.toggle('is-active', mode === 'register');
    this.authSubmitBtn.textContent = mode === 'login' ? 'Zaloguj się' : 'Utwórz konto i graj';
    this.authPasswordInput.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    this.authErrorEl.textContent = '';
  }

  private openAuthOverlay(open: boolean): void {
    this.authOverlayEl.classList.toggle('is-open', open);
    if (open) {
      this.authErrorEl.textContent = '';
      this.authPasswordInput.value = '';
      setTimeout(() => this.authUsernameInput.focus(), 50);
    }
  }

  private submitAuth(): void {
    const username = this.authUsernameInput.value;
    const password = this.authPasswordInput.value;
    const res =
      this.authMode === 'login'
        ? authStorage.login(username, password)
        : authStorage.register(username, password);

    if (!res.ok) {
      this.authErrorEl.textContent = res.error;
      return;
    }
    this.onAuthenticated(res.profile);
  }

  private onAuthenticated(profile: UserProfile, explicitLevel?: LevelDef): void {
    this.user = profile;
    this.currentLang = profile.preferredLanguage ?? 'python';
    this.openAuthOverlay(false);
    this.updateUserHeader();

    if (explicitLevel) {
      this.loadLevel(explicitLevel);
      return;
    }
    const nextUnfinished =
      CAMPAIGN_LEVELS.find((lvl) => !profile.progress[lvl.id]?.completed) ?? CAMPAIGN_LEVELS[0];
    this.loadLevel(nextUnfinished);
  }

  private updateUserHeader(): void {
    const maxStars = CAMPAIGN_LEVELS.length * 3;
    if (!this.user) {
      this.userNameEl.textContent = 'Gość';
      this.userStarsEl.textContent = `★ 0/${maxStars}`;
      return;
    }
    const totalStars = CAMPAIGN_LEVELS.reduce(
      (acc, lvl) => acc + (this.user!.progress[lvl.id]?.stars ?? 0),
      0
    );
    this.userNameEl.textContent = this.user.username;
    this.userStarsEl.textContent = `★ ${totalStars}/${maxStars}`;
  }

  // --- Level & Language Management ---

  private selectLanguage(lang: LanguageId): void {
    if (this.currentLang === lang) return;
    if (this.user) {
      authStorage.saveCodeDraft(
        this.user.username,
        this.currentLevel.id,
        this.currentLang,
        this.getActiveEditorValue()
      );
      authStorage.setPreferredLanguage(this.user.username, lang);
    }
    this.currentLang = lang;
    this.syncLanguageUI();
    this.loadEditorCodeForCurrentLevel();
    this.resetSimulation();
    soundEngine.playUiClick();
  }

  private syncLanguageUI(): void {
    for (const [id, btn] of this.langBtns) {
      btn.classList.toggle('is-active', id === this.currentLang);
    }
    const isBlocks = this.currentLang === 'blocks';
    this.editor.setVisible(!isBlocks);
    this.blockEditor.setVisible(isBlocks);

    const meta = LANGUAGES.find((l) => l.id === this.currentLang)!;
    this.fileLabelEl.textContent = isBlocks
      ? `program_${this.currentLevel.number.replace('.', '_')}`
      : `mission_${this.currentLevel.number.replace('.', '_')}${meta.fileExt}`;
    this.briefTargetsEl.innerHTML = `
      <span>★★ ≤ ${this.currentLevel.stars.maxSteps} kroków</span>
      <span>★★★ ≤ ${this.currentLevel.stars.maxLines} ${isBlocks ? 'klocków' : 'linii'}</span>
    `;
    this.renderRubric();

    if (!isBlocks) {
      this.editor.setLanguage(this.currentLang);
    }
    this.renderApiDrawer();
    this.scheduleSyntaxCheck();
  }

  private renderApiDrawer(): void {
    const snippets = getApiSnippets(this.currentLang);
    const isBlocks = this.currentLang === 'blocks';
    this.apiSectionEl.innerHTML = `
      <div class="api-grid">
        ${snippets
          .map(
            (s, i) => `
          <button class="api-item" data-snippet-idx="${i}" type="button" ${
              isBlocks ? 'disabled' : 'title="Kliknij, aby wstawić do edytora"'
            }>
            <div class="api-item-top">
              <code>${this.escapeHtml(s.code)}</code>
              ${s.cost ? `<span class="api-cost ${s.cost.startsWith('0') ? 'is-free' : 'is-turn'}">${s.cost}</span>` : ''}
            </div>
            <small>${this.escapeHtml(s.desc)}</small>
          </button>
        `
          )
          .join('')}
      </div>
    `;
    if (!isBlocks) {
      this.apiSectionEl.querySelectorAll<HTMLButtonElement>('.api-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.snippetIdx);
          const sn = snippets[idx];
          if (sn) this.editor.insertSnippet(sn.code);
        });
      });
    }
  }

  private loadEditorCodeForCurrentLevel(): void {
    const saved = this.user?.savedCode[this.currentLevel.id]?.[this.currentLang];
    const source = saved ?? this.getStarterSource(this.currentLevel, this.currentLang);
    this.setActiveEditorValue(source);
    this.scheduleSyntaxCheck();
  }

  loadLevel(level: LevelDef): void {
    this.currentLevel = level;
    this.lastRunResult = null;
    this.initialRunSnap = null;
    this.currentVariables = {};
    this.sandboxLimitMult = 1;
    this.isPlaying = false;
    this.isPaused = false;
    soundEngine.stopRotor();
    this.hideOutcome();
    this.selectInfoTab('brief');

    this.root.querySelector('#topbar-level-num')!.textContent = level.number;
    this.root.querySelector('#topbar-level-name')!.textContent = level.title;
    this.briefChapterEl.textContent = level.isCustom
      ? 'Sandbox / Własna misja'
      : `Rozdział ${level.chapter}: ${level.chapterTitle}`;
    this.briefDescEl.textContent = level.briefing;
    this.hintTextEl.textContent = level.hint;

    this.syncLanguageUI();
    this.loadEditorCodeForCurrentLevel();

    const freshSim = new DroneSimulator(level);
    const snap = freshSim.getSnapshot();
    this.initialRunSnap = snap;
    this.scene.loadLevel(level, snap);
    this.syncGhostTrace();
    this.timeline.setEvents([], -1);
    this.timeline.setPlaying(false);
    this.updateHud(snap);
    this.updatePlaybackButtons();

    this.consoleBodyEl.innerHTML = '';
    this.appendConsole(
      'info',
      `Misja ${level.number} (${level.title}) gotowa. Skróty: Ctrl+Enter = uruchom, F10 = krok.`
    );
  }

  private renderCampaignModal(): void {
    const chapters = new Map<number, { title: string; levels: LevelDef[] }>();
    for (const lvl of CAMPAIGN_LEVELS) {
      if (!chapters.has(lvl.chapter)) {
        chapters.set(lvl.chapter, { title: lvl.chapterTitle, levels: [] });
      }
      chapters.get(lvl.chapter)!.levels.push(lvl);
    }

    let html = `
      <div class="campaign-sandbox-bar">
        <div>
          <strong>Tryb Sandbox i Edytor Misji</strong>
          <div class="campaign-sandbox-sub">Zbuduj własną planszę z laserami, wiatrem i bramami czasowymi lub edytuj bieżący poziom.</div>
        </div>
        <div class="campaign-sandbox-btns">
          <button id="btn-camp-new-sbx" class="btn-primary" type="button">Nowy Sandbox</button>
          <button id="btn-camp-edit-cur" class="btn-outline" type="button">Edytuj bieżącą mapę</button>
        </div>
      </div>
    `;

    for (const [chNum, ch] of chapters) {
      html += `<div>
        <h3 class="chapter-heading">Rozdział ${chNum}: ${ch.title}</h3>
        <div class="level-grid">
          ${ch.levels
            .map((lvl) => {
              const prog = this.user?.progress[lvl.id];
              const stars = prog?.stars ?? 0;
              const starsHtml = [1, 2, 3]
                .map((n) => `<span class="${n <= stars ? 'earned' : ''}">★</span>`)
                .join('');
              const isCurrent = lvl.id === this.currentLevel.id;
              const hcBadge = prog?.hardcoreCompleted ? `<span class="hc-mini-badge">HC</span>` : '';
              return `
                <button class="level-card${isCurrent ? ' is-current' : ''}" data-level-id="${lvl.id}" type="button">
                  <div class="level-card-top">
                    <span class="level-card-num">${lvl.number}${hcBadge}</span>
                    <span class="level-card-stars">${starsHtml}</span>
                  </div>
                  <div class="level-card-title">${lvl.title}</div>
                  <div class="level-card-sub">${lvl.subtitle}</div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>`;
    }

    this.campaignBodyEl.innerHTML = html;

    this.campaignBodyEl.querySelector('#btn-camp-new-sbx')?.addEventListener('click', () => {
      this.campaignBackdropEl.classList.remove('is-open');
      this.levelEditor.open(createDefaultSandboxLevel());
    });
    this.campaignBodyEl.querySelector('#btn-camp-edit-cur')?.addEventListener('click', () => {
      this.campaignBackdropEl.classList.remove('is-open');
      this.levelEditor.open(this.currentLevel);
    });

    this.campaignBodyEl.querySelectorAll<HTMLButtonElement>('.level-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.levelId!;
        this.campaignBackdropEl.classList.remove('is-open');
        this.loadLevel(getLevelById(id));
      });
    });
  }

  private renderRankingModal(): void {
    const entries = authStorage.getLocalLeaderboard(this.currentLevel.id);
    const badgeLabels: Record<string, string> = {
      'min-steps': 'Min kroków',
      'min-lines': 'Min linii',
      'min-energy': 'Min energii',
      hardcore: 'Hardcore',
    };

    const rowsHtml =
      entries.length > 0
        ? `
        <table class="ranking-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Pilot</th>
              <th>Gwiazdki</th>
              <th>Kroki</th>
              <th>Linie</th>
              <th>Energia</th>
              <th>Odznaki Code Golf</th>
            </tr>
          </thead>
          <tbody>
            ${entries
              .map(
                (e, i) => `
              <tr class="${this.user && e.username === this.user.username ? 'is-me' : ''}">
                <td>${i + 1}</td>
                <td><strong>${this.escapeHtml(e.username)}</strong></td>
                <td>${'★'.repeat(e.stars)}${'☆'.repeat(3 - e.stars)}</td>
                <td>${e.bestSteps ?? '-'}</td>
                <td>${e.bestLines ?? '-'}</td>
                <td>${e.bestEnergy ?? '-'}</td>
                <td>
                  <div class="golf-badges">
                    ${e.badges.map((b) => `<span class="golf-badge is-${b}">${badgeLabels[b]}</span>`).join('')}
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `
        : `<p class="ranking-empty">Brak ukończonych przejazdów dla misji ${this.currentLevel.number}. Ukończ misję, aby trafić do rankingu Code Golf!</p>`;

    this.rankingBodyEl.innerHTML = `
      <div class="ranking-section">
        <h3 class="chapter-heading">Ranking lokalny — Misja ${this.currentLevel.number}: ${this.escapeHtml(this.currentLevel.title)}</h3>
        ${rowsHtml}
      </div>

      <div class="ranking-section save-io-box">
        <h3 class="chapter-heading">Zapis postępów (localStorage — eksport / import JSON)</h3>
        <p class="save-io-sub">Przenieś swój postęp, kod i rekordy Ducha między komputerami lub wykonaj kopię zapasową przed lekcją.</p>
        <div class="save-io-actions">
          <button id="btn-save-export" class="btn-outline" type="button">Eksportuj zapis (.json)</button>
          <button id="btn-save-import" class="btn-outline" type="button">Importuj z pola JSON</button>
        </div>
        <textarea id="save-io-text" class="le-io-textarea" rows="4" placeholder="Kliknij Eksportuj, aby wygenerować JSON, albo wklej tutaj kopię zapisu i kliknij Importuj..."></textarea>
        <div id="save-io-status" class="save-io-status"></div>
      </div>
    `;

    const textarea = this.rankingBodyEl.querySelector<HTMLTextAreaElement>('#save-io-text')!;
    const statusEl = this.rankingBodyEl.querySelector<HTMLElement>('#save-io-status')!;

    this.rankingBodyEl.querySelector('#btn-save-export')?.addEventListener('click', () => {
      if (!this.user) {
        statusEl.textContent = 'Zaloguj się, aby wyeksportować zapis.';
        return;
      }
      const json = authStorage.exportUserSaveJson(this.user.username);
      if (!json) return;
      textarea.value = json;
      try {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dronlab-save-${this.user.username}.json`;
        a.click();
        URL.revokeObjectURL(url);
      } catch {
        // fallback: JSON is still displayed in textarea
      }
      statusEl.textContent = 'Wyeksportowano zapis postępów do JSON (pobrano plik i wstawiono w polu powyżej).';
    });

    this.rankingBodyEl.querySelector('#btn-save-import')?.addEventListener('click', () => {
      if (!this.user) {
        statusEl.textContent = 'Zaloguj się, aby zaimportować zapis.';
        return;
      }
      const raw = textarea.value.trim();
      if (!raw) {
        statusEl.textContent = 'Wklej najpierw zawartość pliku JSON.';
        return;
      }
      const res = authStorage.importUserSaveJson(this.user.username, raw);
      if (!res.ok) {
        statusEl.textContent = `Błąd: ${res.error}`;
      } else {
        this.user = res.profile;
        this.updateUserHeader();
        this.syncGhostTrace();
        statusEl.textContent = 'Zaimportowano i scalono zapis postępów pomyślnie!';
      }
    });
  }

  // --- Execution & Simulation ---

  private getExecutionOptions(): ExecutionOptions {
    return {
      maxOps: 25000 * this.sandboxLimitMult,
      maxActions: 400 * this.sandboxLimitMult,
      maxCallDepth: 64 * this.sandboxLimitMult,
    };
  }

  private runMission(stepOnce: boolean): void {
    this.hideOutcome();
    this.setActiveEditorLine(null);
    this.setActiveEditorErrorLine(null);
    this.consoleBodyEl.innerHTML = '';
    this.currentVariables = {};

    const source = this.getActiveEditorValue();
    if (this.user) {
      authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, source);
    }

    const opts = this.getExecutionOptions();
    const result = this.hardcoreMode
      ? executeHardcore(this.currentLang, source, this.currentLevel, opts)
      : executeProgram(this.currentLang, source, this.currentLevel, opts);
    this.lastRunResult = result;

    if (result.error && result.events.length === 0) {
      soundEngine.stopRotor();
      if (this.consoleCollapsed) {
        this.consoleCollapsed = false;
        this.consolePanelEl.classList.remove('is-collapsed');
        this.consoleToggleBtn.textContent = 'Debugger ▾';
      }
      this.setActiveEditorErrorLine(result.error.line);
      this.appendConsole('error', `Linia ${result.error.line}: ${result.error.message}`);
      if (result.error.hint) {
        this.appendConsole('info', `Wskazówka: ${result.error.hint}`);
      }
      this.timeline.setEvents([], -1);
      this.showOutcome(result);
      return;
    }

    const initialSnap = new DroneSimulator(this.currentLevel).getSnapshot();
    this.initialRunSnap = initialSnap;
    this.timeline.setEvents(result.events, -1);

    this.isPlaying = !stepOnce;
    this.isPaused = stepOnce;
    this.timeline.setPlaying(this.isPlaying);
    this.updatePlaybackButtons();

    if (!stepOnce) {
      soundEngine.startRotor();
    }
    this.scene.setSpeed(this.speed);
    this.scene.playEvents(result.events, initialSnap, stepOnce);
  }

  private handleTimelinePlayPause(): void {
    if (!this.lastRunResult) {
      this.runMission(false);
      return;
    }
    const idx = this.scene.getCurrentEventIndex();
    if (idx >= this.lastRunResult.events.length - 1 && !this.isPlaying) {
      // Restart playback from beginning
      if (this.initialRunSnap) {
        this.isPlaying = true;
        this.isPaused = false;
        this.timeline.setPlaying(true);
        this.updatePlaybackButtons();
        soundEngine.startRotor();
        this.scene.playEvents(this.lastRunResult.events, this.initialRunSnap, false);
      }
      return;
    }
    this.togglePause();
  }

  private togglePause(): void {
    if (!this.lastRunResult) return;
    if (this.isPlaying && !this.isPaused) {
      this.scene.pause();
      soundEngine.stopRotor();
      this.isPaused = true;
      this.isPlaying = false;
    } else {
      this.scene.resume();
      soundEngine.startRotor();
      this.isPaused = false;
      this.isPlaying = true;
    }
    this.timeline.setPlaying(this.isPlaying);
    this.updatePlaybackButtons();
  }

  private handleStep(): void {
    if (!this.lastRunResult) {
      this.runMission(true);
      return;
    }
    soundEngine.stopRotor();
    this.isPaused = true;
    this.isPlaying = false;
    this.timeline.setPlaying(false);
    this.scene.stepForward();
    this.updatePlaybackButtons();
  }

  private handleStepBackward(): void {
    if (!this.lastRunResult) return;
    const cur = this.scene.getCurrentEventIndex();
    this.seekToTimelineIndex(cur - 1);
  }

  private seekToTimelineIndex(idx: number): void {
    if (!this.lastRunResult || !this.initialRunSnap) return;
    soundEngine.stopRotor();
    this.isPlaying = false;
    this.isPaused = true;
    this.timeline.setPlaying(false);
    this.updatePlaybackButtons();

    const clamped = Math.max(-1, Math.min(this.lastRunResult.events.length - 1, idx));
    this.scene.seekToIndex(clamped, this.lastRunResult.events, this.initialRunSnap);
    this.timeline.setActiveIndex(clamped);

    if (clamped >= 0) {
      const ev = this.lastRunResult.events[clamped];
      this.setActiveEditorLine(ev.line);
      this.currentVariables = ev.variables ?? {};
      this.updateHud(ev.snapshot);
    } else {
      this.setActiveEditorLine(null);
      this.currentVariables = {};
      this.updateHud(this.initialRunSnap);
    }
  }

  private resetSimulation(): void {
    this.scene.stopPlayback();
    soundEngine.stopRotor();
    this.lastRunResult = null;
    this.currentVariables = {};
    this.isPlaying = false;
    this.isPaused = false;
    this.setActiveEditorLine(null);
    this.setActiveEditorErrorLine(null);
    this.hideOutcome();

    const snap = new DroneSimulator(this.currentLevel).getSnapshot();
    this.initialRunSnap = snap;
    this.scene.applySnapshotImmediate(snap);
    this.timeline.setEvents([], -1);
    this.timeline.setPlaying(false);
    this.updateHud(snap);
    this.updatePlaybackButtons();
  }

  private updatePlaybackButtons(): void {
    this.pauseBtnEl.disabled = !this.lastRunResult || (!this.isPlaying && !this.isPaused);
    this.pauseBtnEl.textContent = this.isPaused ? 'Wznów' : 'Pauza';
  }

  private handleSimEventStart(ev: SimEvent, idx: number): void {
    this.setActiveEditorLine(ev.line);
    this.timeline.setActiveIndex(idx);
    this.currentVariables = ev.variables ?? {};
    soundEngine.playEvent(ev.type);

    // Subtle telemetry audio alerts for low battery or imminent laser
    if (
      ev.type === 'move' &&
      ev.snapshot.maxBattery !== null &&
      ev.snapshot.battery > 0 &&
      ev.snapshot.battery <= 2
    ) {
      soundEngine.playLowBatteryWarning();
    } else if (ev.type === 'wait' && ev.snapshot.lasers.some((l) => l.warningNext)) {
      soundEngine.playLaserWarning();
    }

    if (ev.type === 'log' && ev.message) {
      this.appendConsole('info', ev.message, ev.turn, idx);
    } else if (ev.type === 'scan' && ev.message) {
      this.appendConsole('info', ev.message, ev.turn, idx);
    } else if (
      (ev.type === 'pickup' ||
        ev.type === 'drop' ||
        ev.type === 'activate' ||
        ev.type === 'charge' ||
        ev.type === 'wind_push' ||
        ev.type === 'gate_close') &&
      ev.message
    ) {
      this.appendConsole('log', ev.message, ev.turn, idx);
    } else if (
      ev.type === 'crash' ||
      ev.type === 'cargo_damaged' ||
      ev.type === 'laser_hit' ||
      ev.type === 'battery_empty' ||
      ev.type === 'incomplete'
    ) {
      this.setActiveEditorErrorLine(ev.line);
      const loc = this.currentLang === 'blocks' ? `Klocek #${ev.line}` : `Linia ${ev.line}`;
      this.appendConsole('error', `${loc}: ${ev.message ?? 'Błąd symulacji.'}`, ev.turn, idx);
      if (ev.hint) {
        this.appendConsole('info', `Wskazówka: ${ev.hint}`, ev.turn, idx);
      }
    } else if (ev.type === 'victory') {
      this.appendConsole('success', ev.message ?? 'Misja zaliczona.', ev.turn, idx);
    }

    if (this.activeDebugTab === 'vars') {
      this.renderVariablesInspector();
    }
  }

  private handlePlaybackComplete(): void {
    this.isPlaying = false;
    this.isPaused = false;
    soundEngine.stopRotor();
    this.timeline.setPlaying(false);
    this.updatePlaybackButtons();

    const res = this.lastRunResult;
    if (!res) return;

    if (res.error && res.error.phase === 'runtime') {
      this.setActiveEditorErrorLine(res.error.line);
      this.appendConsole('error', `Linia ${res.error.line}: ${res.error.message}`);
      if (res.error.hint) {
        this.appendConsole('info', `Wskazówka: ${res.error.hint}`);
      }
    }

    if (res.success && this.user) {
      const updated = authStorage.saveProgress(
        this.user.username,
        this.currentLevel.id,
        res.starsEarned,
        res.stepsUsed,
        res.codeLines,
        {
          energyUsed: res.energyUsed,
          ghostTrace: res.ghostTrace,
          hardcore: this.hardcoreMode,
        }
      );
      if (updated) {
        this.user = updated;
        this.updateUserHeader();
        this.syncGhostTrace();
      }
    }

    this.showOutcome(res);
  }

  private updateHud(snap: WorldSnapshot): void {
    this.lastSnapshot = snap;
    this.hudPosEl.textContent = `(${snap.droneX},${snap.droneY}) ${DIR_NAMES[snap.droneDir]}`;
    this.hudStepsEl.textContent = `${snap.steps}/${this.currentLevel.stars.maxSteps}`;
    this.hudEnergyEl.textContent = `${snap.energyUsed}`;

    if (snap.maxBattery !== null) {
      this.hudBatteryItemEl.style.display = 'inline-flex';
      const pct = Math.max(0, Math.min(100, (snap.battery / snap.maxBattery) * 100));
      this.hudBatteryTextEl.textContent = `${snap.battery}/${snap.maxBattery}`;
      this.hudBatteryFillEl.style.width = `${pct}%`;
      this.hudBatteryFillEl.classList.toggle('is-low', pct <= 25);
      this.hudBatteryFillEl.classList.toggle('is-mid', pct > 25 && pct <= 55);
    } else {
      this.hudBatteryItemEl.style.display = 'none';
    }

    if (snap.packages.length > 0) {
      this.hudCargoItemEl.style.display = 'inline-flex';
      const delivered = snap.packages.filter((p) => p.delivered).length;
      const carry = snap.carryingId ? `#${snap.carryingId} (` : '';
      const suffix = snap.carryingId ? ')' : '';
      this.hudCargoTextEl.textContent = `${carry}${delivered}/${snap.packages.length}${suffix}`;
    } else {
      this.hudCargoItemEl.style.display = 'none';
    }

    if (snap.totalScanZones > 0) {
      this.hudScanItemEl.style.display = 'inline-flex';
      this.hudScanTextEl.textContent = `${snap.scannedZones.length}/${snap.totalScanZones}`;
    } else {
      this.hudScanItemEl.style.display = 'none';
    }

    const activeGateTimer = snap.sensors.gateTimer;
    if (activeGateTimer > 0) {
      this.hudGateItemEl.style.display = 'inline-flex';
      this.hudGateTextEl.textContent = `${activeGateTimer}t`;
    } else {
      this.hudGateItemEl.style.display = 'none';
    }

    if (this.activeDebugTab === 'vars') {
      this.renderVariablesInspector();
    }
  }

  private renderVariablesInspector(): void {
    const varEntries = Object.entries(this.currentVariables);
    const varsHtml =
      varEntries.length > 0
        ? varEntries
            .map(
              ([k, v]) =>
                `<span class="var-chip"><code>${this.escapeHtml(k)}</code> = <strong>${this.escapeHtml(v)}</strong></span>`
            )
            .join('')
        : '<span class="vars-empty">Brak zmiennych lokalnych w tej turze.</span>';

    const s = this.lastSnapshot?.sensors;
    const sensorRows: [string, string, boolean][] = s
      ? [
          ['front_clear', s.frontClear ? 'TAK' : 'NIE', s.frontClear],
          ['left_clear', s.leftClear ? 'TAK' : 'NIE', s.leftClear],
          ['right_clear', s.rightClear ? 'TAK' : 'NIE', s.rightClear],
          ['laser_ahead', s.laserAhead ? 'TAK (!)' : 'NIE', !s.laserAhead],
          ['on_scan_zone', s.onScanZone ? 'TAK (Z)' : 'NIE', s.onScanZone],
          ['in_wind', s.inWind ? 'TAK' : 'NIE', s.inWind],
          ['carrying', s.carrying ? `TAK (${s.packageType})` : 'NIE', s.carrying],
          ['gate_timer', `${s.gateTimer}`, s.gateTimer > 0],
        ]
      : [];

    this.varsBodyEl.innerHTML = `
      <div class="vars-group">
        <span class="vars-label">Zmienne VM:</span>
        <div class="vars-list">${varsHtml}</div>
      </div>
      <div class="vars-group">
        <span class="vars-label">Czujniki (0 tur):</span>
        <div class="vars-list">
          ${sensorRows
            .map(
              ([name, val, ok]) =>
                `<span class="sensor-chip ${ok ? 'is-true' : 'is-false'}"><code>${name}</code> <strong>${val}</strong></span>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  private appendConsole(
    kind: 'log' | 'info' | 'error' | 'success',
    msg: string,
    turn?: number,
    eventIdx?: number
  ): void {
    const row = document.createElement('div');
    row.className = `log-line${kind === 'error' ? ' is-error' : kind === 'success' ? ' is-success' : kind === 'info' ? ' is-info' : ''}`;
    const prefix = kind === 'error' ? 'Błąd' : kind === 'success' ? 'OK' : kind === 'info' ? 'Info' : 'Dron';
    const turnTag =
      turn !== undefined && eventIdx !== undefined
        ? `<button type="button" class="log-turn-btn" title="Przejdź do tury ${turn} na osi czasu">[T${turn}]</button>`
        : '';
    row.innerHTML = `${turnTag}<span class="log-tag">${prefix}:</span><span></span>`;
    row.querySelector('span:last-child')!.textContent = msg;
    if (eventIdx !== undefined) {
      row.querySelector('.log-turn-btn')?.addEventListener('click', () => {
        this.seekToTimelineIndex(eventIdx);
      });
    }
    this.consoleBodyEl.appendChild(row);
    this.consoleBodyEl.scrollTop = this.consoleBodyEl.scrollHeight;
  }

  private showOutcome(result: RunResult): void {
    const currIdx = CAMPAIGN_LEVELS.findIndex((l) => l.id === this.currentLevel.id);
    const nextLevel = currIdx >= 0 && currIdx < CAMPAIGN_LEVELS.length - 1 ? CAMPAIGN_LEVELS[currIdx + 1] : null;
    const unitLabel = this.currentLang === 'blocks' ? 'Klocki' : 'Linie';

    const starsHtml = [1, 2, 3]
      .map((n) => `<span class="outcome-star${n <= result.starsEarned ? ' is-earned' : ''}">★</span>`)
      .join('');

    const winDetail =
      result.starsEarned === 3
        ? 'Pełna liczba gwiazdek za optymalną trasę i zwięzły program.'
        : result.starsEarned === 2
        ? 'Cel osiągnięty. Skróć program, aby zdobyć trzecią gwiazdkę.'
        : 'Cel osiągnięty. Zoptymalizuj trasę i liczbę instrukcji.';
    const outcomeCopy = result.success ? winDetail : (result.outcomeReason ?? '');

    const hcHtml = result.hardcoreSummary
      ? `<div class="hc-summary">${result.hardcoreSummary
          .map(
            (v) =>
              `<span class="hc-var-chip ${v.success ? 'is-ok' : 'is-fail'}">W${v.variant + 1}: ${v.success ? 'OK' : 'BŁĄD'}</span>`
          )
          .join('')}</div>`
      : '';

    const diagHtml =
      !result.success && (result.error?.conditionContext || result.error?.hint)
        ? `<div class="outcome-diag">
            ${result.error.conditionContext ? `<span class="outcome-ctx">Stan: ${this.escapeHtml(result.error.conditionContext)}</span>` : ''}
            ${result.error.hint ? `<span class="outcome-hint">${this.escapeHtml(result.error.hint)}</span>` : ''}
          </div>`
        : '';

    const expandLimitBtn = result.limitExceeded
      ? `<button id="btn-expand-vm-limit" class="btn-outline" type="button">Zwiększ limit VM (2x) i ponów</button>`
      : '';

    this.outcomeDockEl.innerHTML = `
      <div class="outcome-info">
        <div class="outcome-row">
          <strong class="outcome-title ${result.success ? 'is-win' : 'is-fail'}">
            ${result.success ? 'Misja ukończona' : 'Przerwano lot'}
          </strong>
          <span class="outcome-stars">${starsHtml}</span>
          <span class="outcome-stat">Kroki: ${result.stepsUsed}/${this.currentLevel.stars.maxSteps}</span>
          <span class="outcome-stat">${unitLabel}: ${result.codeLines}/${this.currentLevel.stars.maxLines}</span>
          <span class="outcome-stat">Energia: ${result.energyUsed}</span>
          ${hcHtml}
        </div>
        <p class="outcome-msg">${this.escapeHtml(outcomeCopy)}</p>
        ${diagHtml}
      </div>
      <div class="outcome-actions">
        ${expandLimitBtn}
        <button id="btn-outcome-retry" class="btn-outline" type="button">Popraw</button>
        ${
          result.success && nextLevel
            ? `<button id="btn-outcome-next" class="btn-primary" type="button">Następna misja (${nextLevel.number})</button>`
            : ''
        }
      </div>
    `;

    this.outcomeDockEl.classList.add('is-visible');
    this.outcomeDockEl.querySelector('#btn-outcome-retry')!.addEventListener('click', () => {
      this.resetSimulation();
    });
    this.outcomeDockEl.querySelector('#btn-expand-vm-limit')?.addEventListener('click', () => {
      this.sandboxLimitMult = Math.min(8, this.sandboxLimitMult * 2);
      this.runMission(false);
    });
    const nextBtn = this.outcomeDockEl.querySelector('#btn-outcome-next');
    if (nextBtn && nextLevel) {
      nextBtn.addEventListener('click', () => this.loadLevel(nextLevel));
    }
  }

  private hideOutcome(): void {
    this.outcomeDockEl.classList.remove('is-visible');
    this.outcomeDockEl.innerHTML = '';
  }

  private escapeHtml(str: string): string {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

import {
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
import { DroneSimulator, DIR_NAMES } from '../engine/simulator';
import { executeProgram, getApiSnippets, LANGUAGES, parseProgram } from '../lang';
import { getStarterBlocksJson } from '../lang/blocks';
import { ParseError } from '../lang/ast';
import { DroneScene } from '../scene3d/DroneScene';
import { getWorldTheme, WORLD_THEMES } from '../scene3d/themes';
import { CodeEditor } from './CodeEditor';
import { BlockEditor } from './BlockEditor';
import { authStorage } from '../auth/storage';
import { soundEngine } from '../audio/soundEngine';

type InfoTab = 'brief' | 'api' | 'hint';

const WORLD_THEME_PREF_KEY = 'dronlab_world_theme_v1';
const UI_MODE_PREF_KEY = 'dronlab_ui_mode_v1';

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

export class DronGameApp {
  private root: HTMLElement;
  private user: UserProfile | null = null;
  private currentLevel: LevelDef = CAMPAIGN_LEVELS[0];
  private currentLang: LanguageId = 'python';
  private worldTheme: WorldThemeId = readSavedTheme();
  private uiMode: UiMode = readSavedUiMode();
  private scene!: DroneScene;
  private editor!: CodeEditor;
  private blockEditor!: BlockEditor;

  private lastRunResult: RunResult | null = null;
  private isPlaying = false;
  private isPaused = false;
  private speed = 1;
  private authMode: 'login' | 'register' = 'login';
  private activeInfoTab: InfoTab = 'brief';
  private infoCollapsed = false;
  private consoleCollapsed = false;
  private syntaxTimer: number | null = null;

  // Cached DOM references
  private missionBtnEl!: HTMLButtonElement;
  private langBtns = new Map<LanguageId, HTMLButtonElement>();
  private soundBtnEl!: HTMLButtonElement;
  private modeBtnEl!: HTMLButtonElement;
  private themeSelectEl!: HTMLSelectElement;
  private userNameEl!: HTMLElement;
  private userStarsEl!: HTMLElement;
  private infoBodyEl!: HTMLElement;
  private infoCollapseBtn!: HTMLButtonElement;
  private briefSectionEl!: HTMLElement;
  private apiSectionEl!: HTMLElement;
  private hintSectionEl!: HTMLElement;
  private briefChapterEl!: HTMLElement;
  private briefTargetsEl!: HTMLElement;
  private briefDescEl!: HTMLElement;
  private hintTextEl!: HTMLElement;
  private fileLabelEl!: HTMLElement;
  private syntaxStatusEl!: HTMLElement;
  private consolePanelEl!: HTMLElement;
  private consoleBodyEl!: HTMLElement;
  private consoleToggleBtn!: HTMLButtonElement;
  private runBtnEl!: HTMLButtonElement;
  private pauseBtnEl!: HTMLButtonElement;
  private stepBtnEl!: HTMLButtonElement;
  private hudDirEl!: HTMLElement;
  private hudStepsEl!: HTMLElement;
  private hudBatteryItemEl!: HTMLElement;
  private hudBatteryTextEl!: HTMLElement;
  private hudBatteryFillEl!: HTMLElement;
  private hudCargoItemEl!: HTMLElement;
  private hudCargoLabelEl!: HTMLElement;
  private hudCargoTextEl!: HTMLElement;
  private outcomeDockEl!: HTMLElement;
  private campaignBackdropEl!: HTMLElement;
  private campaignBodyEl!: HTMLElement;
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

    const existing = authStorage.getCurrentUser();
    if (existing) {
      this.onAuthenticated(existing);
    } else {
      this.loadLevel(CAMPAIGN_LEVELS[0]);
      this.openAuthOverlay(true);
    }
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
          <button id="btn-mission-picker" class="mission-picker-btn" type="button" title="Wybierz misję z kampanii">
            <span class="mission-num" id="topbar-level-num">1.1</span>
            <span class="mission-name" id="topbar-level-name">Pierwszy Start</span>
            <span class="mission-caret" aria-hidden="true">▾</span>
          </button>
        </div>

        <nav class="lang-switcher" aria-label="Wybór języka programowania">
          ${LANGUAGES.map((l) => {
            const label = l.id === 'javascript' ? 'JS' : l.label;
            return `<button id="lang-btn-${l.id}" class="lang-btn" data-lang="${l.id}" type="button">${label}</button>`;
          }).join('')}
        </nav>

        <div class="topbar-group topbar-user">
          <button id="btn-ui-mode" class="btn-subtle btn-with-icon" type="button" title="Przełącz motyw jasny i ciemny"></button>
          <button id="btn-sound-toggle" class="btn-subtle btn-with-icon" type="button" title="Włącz lub wycisz dźwięk drona"></button>
          <span class="topbar-sep" aria-hidden="true"></span>
          <span class="user-stars" id="user-stars-total" title="Zdobyte gwiazdki">★ 0/36</span>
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
                <button class="info-tab" data-info-tab="hint" role="tab" type="button">Podpowiedź</button>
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
              <button id="btn-run" class="btn-primary btn-with-icon" type="button">${ICON_PLAY}<span>Uruchom</span></button>
              <button id="btn-step" class="btn-outline" type="button">Krok</button>
              <button id="btn-pause" class="btn-outline" type="button" disabled>Pauza</button>
              <button id="btn-reset-sim" class="btn-outline" type="button">Reset</button>
            </div>
            <div class="exec-right">
              <div class="speed-group" role="group" aria-label="Prędkość symulacji">
                ${[1, 2, 4, 8]
                  .map(
                    (s) =>
                      `<button class="speed-btn${s === 1 ? ' is-active' : ''}" data-speed="${s}" type="button">${s}x</button>`
                  )
                  .join('')}
              </div>
              <button id="btn-reset-code" class="btn-subtle" type="button" title="Przywróć szablon startowy">Szablon</button>
            </div>
          </div>

          <div class="console-panel" id="console-panel">
            <div class="console-header">
              <button id="btn-toggle-console" class="console-toggle" type="button">Konsola ▾</button>
              <button id="btn-clear-console" class="btn-link" type="button">Wyczyść</button>
            </div>
            <div class="console-body" id="console-body"></div>
          </div>
        </section>

        <div class="splitter" id="workspace-splitter" role="separator" aria-orientation="vertical" title="Przeciągnij, aby zmienić proporcję okien"></div>

        <section class="pane-right" aria-label="Podgląd 3D komory testowej">
          <div class="viewport-bar">
            <div class="telemetry-strip">
              <div class="telemetry-item">
                <span class="telemetry-key">Kurs</span>
                <strong id="hud-dir">E</strong>
              </div>
              <div class="telemetry-item">
                <span class="telemetry-key">Kroki</span>
                <strong id="hud-steps">0</strong>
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
            </div>

            <div class="camera-controls">
              <label class="theme-picker-wrap" for="select-world-theme">
                <span class="theme-picker-label">Temat</span>
                <select id="select-world-theme" class="theme-select" aria-label="Wybierz temat 3D">
                  ${WORLD_THEMES.map(
                    (t) => `<option value="${t.id}">${t.label}</option>`
                  ).join('')}
                </select>
              </label>
              <button id="btn-zoom-out" class="btn-cam-sq" type="button" title="Oddal kamerę" aria-label="Oddal kamerę">−</button>
              <button id="btn-zoom-in" class="btn-cam-sq" type="button" title="Przybliż kamerę" aria-label="Przybliż kamerę">+</button>
              <button id="btn-reset-camera" class="btn-subtle" type="button">Resetuj widok</button>
            </div>
          </div>

          <div class="viewport-stage">
            <div class="viewport-canvas" id="viewport-3d"></div>
          </div>

          <div class="outcome-dock" id="outcome-banner" role="status"></div>
        </section>
      </main>

      <div class="modal-backdrop" id="campaign-backdrop">
        <div class="campaign-modal" role="dialog" aria-modal="true" aria-label="Wybór misji">
          <div class="modal-head">
            <h2>Kampania: 5 rozdziałów (12 misji)</h2>
            <button id="btn-close-campaign" class="modal-close" type="button" aria-label="Zamknij">×</button>
          </div>
          <div class="campaign-body" id="campaign-body"></div>
        </div>
      </div>

      <div class="auth-overlay" id="auth-overlay">
        <div class="auth-card" role="dialog" aria-modal="true" aria-label="Logowanie do DronLab">
          <div class="auth-head">
            <h2>DronLab</h2>
            <p class="auth-sub">Zaloguj się lub utwórz lokalne konto, aby zapisywać postęp misji i swój kod.</p>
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
    for (const l of LANGUAGES) {
      this.langBtns.set(l.id, this.root.querySelector(`#lang-btn-${l.id}`)!);
    }
    this.soundBtnEl = this.root.querySelector('#btn-sound-toggle')!;
    this.modeBtnEl = this.root.querySelector('#btn-ui-mode')!;
    this.themeSelectEl = this.root.querySelector('#select-world-theme')!;
    this.userNameEl = this.root.querySelector('#user-display-name')!;
    this.userStarsEl = this.root.querySelector('#user-stars-total')!;
    this.infoBodyEl = this.root.querySelector('#info-body')!;
    this.infoCollapseBtn = this.root.querySelector('#btn-toggle-info')!;
    this.briefSectionEl = this.root.querySelector('#info-pane-brief')!;
    this.apiSectionEl = this.root.querySelector('#info-pane-api')!;
    this.hintSectionEl = this.root.querySelector('#info-pane-hint')!;
    this.briefChapterEl = this.root.querySelector('#brief-chapter')!;
    this.briefTargetsEl = this.root.querySelector('#brief-targets')!;
    this.briefDescEl = this.root.querySelector('#brief-desc')!;
    this.hintTextEl = this.root.querySelector('#hint-text')!;
    this.fileLabelEl = this.root.querySelector('#editor-file-label')!;
    this.syntaxStatusEl = this.root.querySelector('#syntax-status')!;
    this.consolePanelEl = this.root.querySelector('#console-panel')!;
    this.consoleBodyEl = this.root.querySelector('#console-body')!;
    this.consoleToggleBtn = this.root.querySelector('#btn-toggle-console')!;
    this.runBtnEl = this.root.querySelector('#btn-run')!;
    this.pauseBtnEl = this.root.querySelector('#btn-pause')!;
    this.stepBtnEl = this.root.querySelector('#btn-step')!;
    this.hudDirEl = this.root.querySelector('#hud-dir')!;
    this.hudStepsEl = this.root.querySelector('#hud-steps')!;
    this.hudBatteryItemEl = this.root.querySelector('#hud-battery-item')!;
    this.hudBatteryTextEl = this.root.querySelector('#hud-battery-text')!;
    this.hudBatteryFillEl = this.root.querySelector('#hud-battery-fill')!;
    this.hudCargoItemEl = this.root.querySelector('#hud-cargo-item')!;
    this.hudCargoLabelEl = this.root.querySelector('#hud-cargo-label')!;
    this.hudCargoTextEl = this.root.querySelector('#hud-cargo-text')!;
    this.outcomeDockEl = this.root.querySelector('#outcome-banner')!;
    this.campaignBackdropEl = this.root.querySelector('#campaign-backdrop')!;
    this.campaignBodyEl = this.root.querySelector('#campaign-body')!;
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
      onEventStart: (ev) => this.handleSimEventStart(ev),
      onSnapshot: (snap) => this.updateHud(snap),
      onPlaybackEnd: () => this.handlePlaybackComplete(),
    });
    this.scene.setAppearance(this.worldTheme, this.uiMode);

    const editorHost = this.root.querySelector<HTMLElement>('#editor-host')!;
    this.editor = new CodeEditor(editorHost, {
      onChange: (code) => {
        if (this.user && this.currentLang !== 'blocks') {
          authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, code);
        }
        this.scheduleSyntaxCheck();
      },
      onRunShortcut: () => this.runMission(false),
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

    this.consoleToggleBtn.addEventListener('click', () => {
      this.consoleCollapsed = !this.consoleCollapsed;
      this.consolePanelEl.classList.toggle('is-collapsed', this.consoleCollapsed);
      this.consoleToggleBtn.textContent = this.consoleCollapsed ? 'Konsola ▸' : 'Konsola ▾';
    });

    // Execution controls
    this.runBtnEl.addEventListener('click', () => this.runMission(false));
    this.pauseBtnEl.addEventListener('click', () => this.togglePause());
    this.stepBtnEl.addEventListener('click', () => this.handleStep());
    this.root.querySelector('#btn-reset-sim')!.addEventListener('click', () => this.resetSimulation());

    this.root.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.speed = Number(btn.dataset.speed ?? '1');
        this.scene.setSpeed(this.speed);
        this.root.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
      });
    });

    // Camera controls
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
    this.activeInfoTab = tab;
    this.root.querySelectorAll<HTMLButtonElement>('[data-info-tab]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.infoTab === tab);
    });
    this.briefSectionEl.classList.toggle('is-active', tab === 'brief');
    this.apiSectionEl.classList.toggle('is-active', tab === 'api');
    this.hintSectionEl.classList.toggle('is-active', tab === 'hint');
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

  private onAuthenticated(profile: UserProfile): void {
    this.user = profile;
    this.currentLang = profile.preferredLanguage ?? 'python';
    this.openAuthOverlay(false);
    this.updateUserHeader();

    const nextUnfinished =
      CAMPAIGN_LEVELS.find((lvl) => !profile.progress[lvl.id]?.completed) ?? CAMPAIGN_LEVELS[0];
    this.loadLevel(nextUnfinished);
  }

  private updateUserHeader(): void {
    if (!this.user) {
      this.userNameEl.textContent = 'Gość';
      this.userStarsEl.textContent = `★ 0/${CAMPAIGN_LEVELS.length * 3}`;
      return;
    }
    const totalStars = Object.values(this.user.progress).reduce((acc, p) => acc + (p.stars ?? 0), 0);
    this.userNameEl.textContent = this.user.username;
    this.userStarsEl.textContent = `★ ${totalStars}/${CAMPAIGN_LEVELS.length * 3}`;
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
            <code>${s.code.replace(/</g, '&lt;')}</code>
            <small>${s.desc}</small>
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
    this.isPlaying = false;
    this.isPaused = false;
    soundEngine.stopRotor();
    this.hideOutcome();
    this.selectInfoTab('brief');

    this.root.querySelector('#topbar-level-num')!.textContent = level.number;
    this.root.querySelector('#topbar-level-name')!.textContent = level.title;
    this.briefChapterEl.textContent = `Rozdział ${level.chapter}: ${level.chapterTitle}`;
    this.briefDescEl.textContent = level.briefing;
    this.hintTextEl.textContent = level.hint;

    this.syncLanguageUI();
    this.loadEditorCodeForCurrentLevel();

    const freshSim = new DroneSimulator(level);
    const snap = freshSim.getSnapshot();
    this.scene.loadLevel(level, snap);
    this.updateHud(snap);
    this.updatePlaybackButtons();

    this.consoleBodyEl.innerHTML = '';
    this.appendConsole(
      'info',
      `Misja ${level.number} (${level.title}) gotowa. Kliknij Uruchom lub naciśnij Ctrl+Enter.`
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

    let html = '';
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
              return `
                <button class="level-card${isCurrent ? ' is-current' : ''}" data-level-id="${lvl.id}" type="button">
                  <div class="level-card-top">
                    <span class="level-card-num">${lvl.number}</span>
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
    this.campaignBodyEl.querySelectorAll<HTMLButtonElement>('.level-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.levelId!;
        this.campaignBackdropEl.classList.remove('is-open');
        this.loadLevel(getLevelById(id));
      });
    });
  }

  // --- Execution & Simulation ---

  private runMission(stepOnce: boolean): void {
    this.hideOutcome();
    this.setActiveEditorLine(null);
    this.setActiveEditorErrorLine(null);
    this.consoleBodyEl.innerHTML = '';

    const source = this.getActiveEditorValue();
    if (this.user) {
      authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, source);
    }

    const result = executeProgram(this.currentLang, source, this.currentLevel);
    this.lastRunResult = result;

    if (result.error && result.events.length === 0) {
      soundEngine.stopRotor();
      if (this.consoleCollapsed) {
        this.consoleCollapsed = false;
        this.consolePanelEl.classList.remove('is-collapsed');
        this.consoleToggleBtn.textContent = 'Konsola ▾';
      }
      this.setActiveEditorErrorLine(result.error.line);
      this.appendConsole('error', `Linia ${result.error.line}: ${result.error.message}`);
      this.showOutcome(result);
      return;
    }

    const initialSnap = new DroneSimulator(this.currentLevel).getSnapshot();
    this.isPlaying = !stepOnce;
    this.isPaused = stepOnce;
    this.updatePlaybackButtons();

    if (!stepOnce) {
      soundEngine.startRotor();
    }
    this.scene.setSpeed(this.speed);
    this.scene.playEvents(result.events, initialSnap, stepOnce);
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
    this.updatePlaybackButtons();
  }

  private handleStep(): void {
    if (!this.lastRunResult || (!this.isPlaying && !this.isPaused)) {
      this.runMission(true);
      return;
    }
    soundEngine.stopRotor();
    this.isPaused = true;
    this.isPlaying = false;
    this.scene.stepForward();
    this.updatePlaybackButtons();
  }

  private resetSimulation(): void {
    this.scene.stopPlayback();
    soundEngine.stopRotor();
    this.lastRunResult = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.setActiveEditorLine(null);
    this.setActiveEditorErrorLine(null);
    this.hideOutcome();

    const snap = new DroneSimulator(this.currentLevel).getSnapshot();
    this.scene.applySnapshotImmediate(snap);
    this.updateHud(snap);
    this.updatePlaybackButtons();
  }

  private updatePlaybackButtons(): void {
    this.pauseBtnEl.disabled = !this.lastRunResult || (!this.isPlaying && !this.isPaused);
    this.pauseBtnEl.textContent = this.isPaused ? 'Wznów' : 'Pauza';
  }

  private handleSimEventStart(ev: SimEvent): void {
    this.setActiveEditorLine(ev.line);
    soundEngine.playEvent(ev.type);

    if (ev.type === 'log' && ev.message) {
      this.appendConsole('info', ev.message);
    } else if (ev.type === 'scan' && ev.message) {
      this.appendConsole('info', ev.message);
    } else if (
      (ev.type === 'pickup' || ev.type === 'drop' || ev.type === 'activate' || ev.type === 'charge') &&
      ev.message
    ) {
      this.appendConsole('log', ev.message);
    } else if (
      ev.type === 'crash' ||
      ev.type === 'laser_hit' ||
      ev.type === 'battery_empty' ||
      ev.type === 'incomplete'
    ) {
      this.setActiveEditorErrorLine(ev.line);
      const loc = this.currentLang === 'blocks' ? `Klocek #${ev.line}` : `Linia ${ev.line}`;
      this.appendConsole('error', `${loc}: ${ev.message ?? 'Błąd symulacji.'}`);
    } else if (ev.type === 'victory') {
      this.appendConsole('success', ev.message ?? 'Misja zaliczona.');
    }
  }

  private handlePlaybackComplete(): void {
    this.isPlaying = false;
    this.isPaused = false;
    soundEngine.stopRotor();
    this.updatePlaybackButtons();

    const res = this.lastRunResult;
    if (!res) return;

    if (res.error && res.error.phase === 'runtime') {
      this.setActiveEditorErrorLine(res.error.line);
      this.appendConsole('error', `Linia ${res.error.line}: ${res.error.message}`);
    }

    if (res.success && this.user) {
      const updated = authStorage.saveProgress(
        this.user.username,
        this.currentLevel.id,
        res.starsEarned,
        res.stepsUsed,
        res.codeLines
      );
      if (updated) {
        this.user = updated;
        this.updateUserHeader();
      }
    }

    this.showOutcome(res);
  }

  private updateHud(snap: WorldSnapshot): void {
    this.hudDirEl.textContent = DIR_NAMES[snap.droneDir];
    this.hudStepsEl.textContent = `${snap.steps}/${this.currentLevel.stars.maxSteps}`;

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
  }

  private appendConsole(kind: 'log' | 'info' | 'error' | 'success', msg: string): void {
    const row = document.createElement('div');
    row.className = `log-line${kind === 'error' ? ' is-error' : kind === 'success' ? ' is-success' : kind === 'info' ? ' is-info' : ''}`;
    const prefix = kind === 'error' ? 'Błąd' : kind === 'success' ? 'OK' : kind === 'info' ? 'Info' : 'Dron';
    row.innerHTML = `<span class="log-tag">${prefix}:</span><span></span>`;
    row.querySelector('span:last-child')!.textContent = msg;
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

    this.outcomeDockEl.innerHTML = `
      <div class="outcome-info">
        <div class="outcome-row">
          <strong class="outcome-title ${result.success ? 'is-win' : 'is-fail'}">
            ${result.success ? 'Misja ukończona' : 'Przerwano lot'}
          </strong>
          <span class="outcome-stars">${starsHtml}</span>
          <span class="outcome-stat">Kroki: ${result.stepsUsed}/${this.currentLevel.stars.maxSteps}</span>
          <span class="outcome-stat">${unitLabel}: ${result.codeLines}/${this.currentLevel.stars.maxLines}</span>
        </div>
        <p class="outcome-msg">${outcomeCopy}</p>
      </div>
      <div class="outcome-actions">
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
    const nextBtn = this.outcomeDockEl.querySelector('#btn-outcome-next');
    if (nextBtn && nextLevel) {
      nextBtn.addEventListener('click', () => this.loadLevel(nextLevel));
    }
  }

  private hideOutcome(): void {
    this.outcomeDockEl.classList.remove('is-visible');
    this.outcomeDockEl.innerHTML = '';
  }
}

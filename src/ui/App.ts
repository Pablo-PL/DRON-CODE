import { LanguageId, LevelDef, RunResult, SimEvent, UserProfile, WorldSnapshot } from '../types';
import { CAMPAIGN_LEVELS, getLevelById } from '../levels/campaign';
import { DroneSimulator, DIR_NAMES } from '../engine/simulator';
import { executeProgram, getApiSnippets, LANGUAGES } from '../lang';
import { DroneScene } from '../scene3d/DroneScene';
import { CodeEditor } from './CodeEditor';
import { authStorage } from '../auth/storage';

type InfoTab = 'brief' | 'api' | 'hint';

export class DronGameApp {
  private root: HTMLElement;
  private user: UserProfile | null = null;
  private currentLevel: LevelDef = CAMPAIGN_LEVELS[0];
  private currentLang: LanguageId = 'python';
  private scene!: DroneScene;
  private editor!: CodeEditor;

  private lastRunResult: RunResult | null = null;
  private isPlaying = false;
  private isPaused = false;
  private speed = 1;
  private authMode: 'login' | 'register' = 'login';
  private activeInfoTab: InfoTab = 'brief';
  private infoCollapsed = false;
  private consoleCollapsed = false;

  // Cached DOM references
  private missionBtnEl!: HTMLButtonElement;
  private langBtns = new Map<LanguageId, HTMLButtonElement>();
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
    this.renderShell();
    this.initSceneAndEditor();
    this.bindUIEvents();

    const existing = authStorage.getCurrentUser();
    if (existing) {
      this.onAuthenticated(existing);
    } else {
      this.loadLevel(CAMPAIGN_LEVELS[0]);
      this.openAuthOverlay(true);
    }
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
          ${LANGUAGES.map(
            (l) =>
              `<button id="lang-btn-${l.id}" class="lang-btn" data-lang="${l.id}" type="button">${l.label}</button>`
          ).join('')}
        </nav>

        <div class="topbar-group topbar-user">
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
              <button id="btn-run" class="btn-primary" type="button">Uruchom</button>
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
              <button id="btn-reset-code" class="btn-subtle" type="button" title="Przywróć kod startowy">Szablon</button>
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
                <span class="telemetry-key">Ładunek</span>
                <strong id="hud-cargo-text">0/0</strong>
              </div>
            </div>

            <div class="camera-controls">
              <span class="camera-hint">Obrót: przeciągnij 3D</span>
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

  private initSceneAndEditor(): void {
    const viewport = this.root.querySelector<HTMLElement>('#viewport-3d')!;
    this.scene = new DroneScene(viewport, {
      onEventStart: (ev) => this.handleSimEventStart(ev),
      onSnapshot: (snap) => this.updateHud(snap),
      onPlaybackEnd: () => this.handlePlaybackComplete(),
    });

    const editorHost = this.root.querySelector<HTMLElement>('#editor-host')!;
    this.editor = new CodeEditor(editorHost, {
      onChange: (code) => {
        if (this.user) {
          authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, code);
        }
      },
      onRunShortcut: () => this.runMission(false),
    });
  }

  private bindUIEvents(): void {
    for (const [langId, btn] of this.langBtns) {
      btn.addEventListener('click', () => this.selectLanguage(langId));
    }

    // Tabbed Brief / API / Hint panel (never stacks vertically on top of editor)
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

    // Camera controls in dedicated top bar
    this.root.querySelector('#btn-reset-camera')!.addEventListener('click', () => this.scene.resetCamera());
    this.root.querySelector('#btn-zoom-in')!.addEventListener('click', () => this.scene.zoomBy(0.84));
    this.root.querySelector('#btn-zoom-out')!.addEventListener('click', () => this.scene.zoomBy(1.18));

    // Reset code to template
    this.root.querySelector('#btn-reset-code')!.addEventListener('click', () => {
      const template = this.currentLevel.starterCode[this.currentLang];
      this.editor.setValue(template);
      if (this.user) {
        authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, template);
      }
      this.resetSimulation();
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
      authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, this.editor.getValue());
      authStorage.setPreferredLanguage(this.user.username, lang);
    }
    this.currentLang = lang;
    this.syncLanguageUI();
    this.loadEditorCodeForCurrentLevel();
    this.resetSimulation();
  }

  private syncLanguageUI(): void {
    for (const [id, btn] of this.langBtns) {
      btn.classList.toggle('is-active', id === this.currentLang);
    }
    const meta = LANGUAGES.find((l) => l.id === this.currentLang)!;
    this.fileLabelEl.textContent = `mission_${this.currentLevel.number.replace('.', '_')}${meta.fileExt}`;
    this.editor.setLanguage(this.currentLang);
    this.renderApiDrawer();
  }

  private renderApiDrawer(): void {
    const snippets = getApiSnippets(this.currentLang);
    this.apiSectionEl.innerHTML = `
      <div class="api-grid">
        ${snippets
          .map(
            (s, i) => `
          <button class="api-item" data-snippet-idx="${i}" type="button" title="Kliknij, aby wstawić do edytora">
            <code>${s.code.replace(/</g, '&lt;')}</code>
            <small>${s.desc}</small>
          </button>
        `
          )
          .join('')}
      </div>
    `;
    this.apiSectionEl.querySelectorAll<HTMLButtonElement>('.api-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.snippetIdx);
        const sn = snippets[idx];
        if (sn) this.editor.insertSnippet(sn.code);
      });
    });
  }

  private loadEditorCodeForCurrentLevel(): void {
    const saved = this.user?.savedCode[this.currentLevel.id]?.[this.currentLang];
    const code = saved ?? this.currentLevel.starterCode[this.currentLang];
    this.editor.setValue(code);
  }

  loadLevel(level: LevelDef): void {
    this.currentLevel = level;
    this.lastRunResult = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.hideOutcome();
    this.selectInfoTab('brief');

    this.root.querySelector('#topbar-level-num')!.textContent = level.number;
    this.root.querySelector('#topbar-level-name')!.textContent = level.title;
    this.briefChapterEl.textContent = `Rozdział ${level.chapter}: ${level.chapterTitle}`;
    this.briefDescEl.textContent = level.briefing;
    this.briefTargetsEl.innerHTML = `
      <span>★★ ≤ ${level.stars.maxSteps} kroków</span>
      <span>★★★ ≤ ${level.stars.maxLines} linii</span>
    `;
    this.hintTextEl.textContent = level.hint;

    this.syncLanguageUI();
    this.loadEditorCodeForCurrentLevel();

    const freshSim = new DroneSimulator(level);
    const snap = freshSim.getSnapshot();
    this.scene.loadLevel(level, snap);
    this.updateHud(snap);
    this.updatePlaybackButtons();

    this.consoleBodyEl.innerHTML = '';
    this.appendConsole('info', `Misja ${level.number} (${level.title}) gotowa. Skrót uruchomienia: Ctrl+Enter.`);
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
    this.editor.setActiveLine(null);
    this.editor.setErrorLine(null);
    this.consoleBodyEl.innerHTML = '';

    const code = this.editor.getValue();
    if (this.user) {
      authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, code);
    }

    const result = executeProgram(this.currentLang, code, this.currentLevel);
    this.lastRunResult = result;

    if (result.error && result.events.length === 0) {
      if (this.consoleCollapsed) {
        this.consoleCollapsed = false;
        this.consolePanelEl.classList.remove('is-collapsed');
        this.consoleToggleBtn.textContent = 'Konsola ▾';
      }
      this.editor.setErrorLine(result.error.line);
      this.appendConsole('error', `Linia ${result.error.line}: ${result.error.message}`);
      this.showOutcome(result);
      return;
    }

    const initialSnap = new DroneSimulator(this.currentLevel).getSnapshot();
    this.isPlaying = !stepOnce;
    this.isPaused = stepOnce;
    this.updatePlaybackButtons();

    this.scene.setSpeed(this.speed);
    this.scene.playEvents(result.events, initialSnap, stepOnce);
  }

  private togglePause(): void {
    if (!this.lastRunResult) return;
    if (this.isPlaying && !this.isPaused) {
      this.scene.pause();
      this.isPaused = true;
      this.isPlaying = false;
    } else {
      this.scene.resume();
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
    this.isPaused = true;
    this.isPlaying = false;
    this.scene.stepForward();
    this.updatePlaybackButtons();
  }

  private resetSimulation(): void {
    this.scene.stopPlayback();
    this.lastRunResult = null;
    this.isPlaying = false;
    this.isPaused = false;
    this.editor.setActiveLine(null);
    this.editor.setErrorLine(null);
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
    this.editor.setActiveLine(ev.line);
    if (ev.type === 'log' && ev.message) {
      this.appendConsole('info', ev.message);
    } else if (ev.type === 'scan' && ev.message) {
      this.appendConsole('info', ev.message);
    } else if ((ev.type === 'pickup' || ev.type === 'drop' || ev.type === 'activate' || ev.type === 'charge') && ev.message) {
      this.appendConsole('log', ev.message);
    } else if (ev.type === 'crash' || ev.type === 'laser_hit' || ev.type === 'battery_empty' || ev.type === 'incomplete') {
      this.editor.setErrorLine(ev.line);
      this.appendConsole('error', `Linia ${ev.line}: ${ev.message ?? 'Błąd symulacji.'}`);
    } else if (ev.type === 'victory') {
      this.appendConsole('success', ev.message ?? 'Misja zaliczona.');
    }
  }

  private handlePlaybackComplete(): void {
    this.isPlaying = false;
    this.isPaused = false;
    this.updatePlaybackButtons();

    const res = this.lastRunResult;
    if (!res) return;

    if (res.error && res.error.phase === 'runtime') {
      this.editor.setErrorLine(res.error.line);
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

    const starsHtml = [1, 2, 3]
      .map((n) => `<span class="outcome-star${n <= result.starsEarned ? ' is-earned' : ''}">★</span>`)
      .join('');

    const winDetail =
      result.starsEarned === 3
        ? 'Pełna liczba gwiazdek za optymalną trasę i zwięzły kod.'
        : result.starsEarned === 2
        ? 'Cel osiągnięty. Skróć kod, aby zdobyć trzecią gwiazdkę.'
        : 'Cel osiągnięty. Zoptymalizuj kroki i kod, aby poprawić wynik.';
    const outcomeCopy = result.success ? winDetail : (result.outcomeReason ?? '');

    this.outcomeDockEl.innerHTML = `
      <div class="outcome-info">
        <div class="outcome-row">
          <strong class="outcome-title ${result.success ? 'is-win' : 'is-fail'}">
            ${result.success ? 'Misja ukończona' : 'Przerwano lot'}
          </strong>
          <span class="outcome-stars">${starsHtml}</span>
          <span class="outcome-stat">Kroki: ${result.stepsUsed}/${this.currentLevel.stars.maxSteps}</span>
          <span class="outcome-stat">Linie: ${result.codeLines}/${this.currentLevel.stars.maxLines}</span>
        </div>
        <p class="outcome-msg">${outcomeCopy}</p>
      </div>
      <div class="outcome-actions">
        <button id="btn-outcome-retry" class="btn-outline" type="button">Popraw kod</button>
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

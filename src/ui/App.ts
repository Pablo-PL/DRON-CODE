import { LanguageId, LevelDef, RunResult, SimEvent, UserProfile, WorldSnapshot } from '../types';
import { CAMPAIGN_LEVELS, getLevelById } from '../levels/campaign';
import { DroneSimulator, DIR_NAMES } from '../engine/simulator';
import { executeProgram, getApiSnippets, LANGUAGES } from '../lang';
import { DroneScene } from '../scene3d/DroneScene';
import { CodeEditor } from './CodeEditor';
import { authStorage } from '../auth/storage';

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

  // Cached DOM references
  private missionBtnEl!: HTMLButtonElement;
  private langBtns = new Map<LanguageId, HTMLButtonElement>();
  private userPillEl!: HTMLElement;
  private briefChapterEl!: HTMLElement;
  private briefTargetsEl!: HTMLElement;
  private briefDescEl!: HTMLElement;
  private hintBoxEl!: HTMLElement;
  private fileLabelEl!: HTMLElement;
  private apiDrawerEl!: HTMLElement;
  private consoleBodyEl!: HTMLElement;
  private runBtnEl!: HTMLButtonElement;
  private pauseBtnEl!: HTMLButtonElement;
  private stepBtnEl!: HTMLButtonElement;
  private hudDirEl!: HTMLElement;
  private hudStepsEl!: HTMLElement;
  private hudBatteryChipEl!: HTMLElement;
  private hudBatteryTextEl!: HTMLElement;
  private hudBatteryFillEl!: HTMLElement;
  private hudCargoChipEl!: HTMLElement;
  private hudCargoTextEl!: HTMLElement;
  private outcomeBannerEl!: HTMLElement;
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

    // Restore session if logged in, otherwise show login card over the live 3D hangar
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
        <div class="topbar-left">
          <div class="brand">
            <div class="brand-mark">D3</div>
            <h1 class="brand-title">DRON<span>//CODE</span></h1>
          </div>
          <button id="btn-mission-picker" class="mission-picker-btn" type="button" title="Wybierz misję z kampanii">
            <span class="mission-badge" id="topbar-level-num">1.1</span>
            <span class="mission-picker-name" id="topbar-level-name">Pierwszy Start</span>
            <span class="mission-picker-chevron">▼</span>
          </button>
        </div>

        <div class="topbar-center">
          <div class="lang-switcher" role="group" aria-label="Wybór języka programowania">
            ${LANGUAGES.map(
              (l) =>
                `<button id="lang-btn-${l.id}" class="lang-btn" data-lang="${l.id}" type="button">${l.label}</button>`
            ).join('')}
          </div>
        </div>

        <div class="topbar-right">
          <div id="user-pill" class="user-pill">
            <span class="user-stars" id="user-stars-total">★ 0/36</span>
            <span class="user-name" id="user-display-name">Gość</span>
          </div>
          <button id="btn-logout" class="btn-ghost-sm" type="button">Wyloguj</button>
        </div>
      </header>

      <main class="workspace">
        <section class="pane-left" id="pane-left">
          <div class="mission-brief">
            <div class="mission-brief-top">
              <span class="mission-chapter-label" id="brief-chapter">Rozdział 1 — Podstawy Lotu</span>
              <div class="star-targets" id="brief-targets"></div>
            </div>
            <p class="mission-desc" id="brief-desc"></p>
            <div class="mission-brief-actions">
              <button id="btn-toggle-hint" class="btn-ghost-sm" type="button">Podpowiedź</button>
              <button id="btn-open-campaign-inline" class="btn-ghost-sm" type="button">Wszystkie misje (12)</button>
            </div>
            <div class="hint-box" id="hint-box"></div>
          </div>

          <div class="editor-toolbar">
            <div class="editor-file-label" id="editor-file-label">
              <strong>mission.py</strong>
              <span>Ctrl+Enter aby uruchomić</span>
            </div>
            <div class="editor-toolbar-actions">
              <button id="btn-api-toggle" class="btn-ghost-sm" type="button">Komendy API</button>
              <button id="btn-reset-code" class="btn-ghost-sm" type="button">Szablon</button>
            </div>
          </div>

          <div class="api-drawer" id="api-drawer"></div>
          <div class="editor-host" id="editor-host"></div>

          <div class="exec-bar">
            <div class="exec-actions">
              <button id="btn-run" class="btn-primary" type="button">▶ Uruchom</button>
              <button id="btn-pause" class="btn-secondary" type="button" disabled>Pauza</button>
              <button id="btn-step" class="btn-secondary" type="button">Krok</button>
              <button id="btn-reset-sim" class="btn-secondary" type="button">Reset</button>
            </div>
            <div class="speed-group" role="group" aria-label="Prędkość animacji">
              ${[1, 2, 4, 8]
                .map(
                  (s) =>
                    `<button class="speed-btn${s === 1 ? ' is-active' : ''}" data-speed="${s}" type="button">${s}x</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="console-panel">
            <div class="console-header">
              <span>Konsola telemetrii</span>
              <button id="btn-clear-console" class="btn-ghost-sm" type="button" style="padding:2px 7px;font-size:10.5px;">Wyczyść</button>
            </div>
            <div class="console-body" id="console-body"></div>
          </div>
        </section>

        <div class="splitter" id="workspace-splitter" title="Przeciągnij, aby zmienić szerokość panelu"></div>

        <section class="pane-right">
          <div class="viewport-canvas" id="viewport-3d"></div>

          <div class="hud-top-left">
            <div class="hud-chip">
              <span class="hud-chip-label">Kurs</span>
              <span id="hud-dir">E</span>
            </div>
            <div class="hud-chip">
              <span class="hud-chip-label">Kroki</span>
              <span id="hud-steps">0</span>
            </div>
            <div class="hud-chip" id="hud-battery-chip">
              <span class="hud-chip-label">Bateria</span>
              <div class="battery-bar"><div class="battery-fill" id="hud-battery-fill" style="width:100%"></div></div>
              <span id="hud-battery-text">∞</span>
            </div>
            <div class="hud-chip" id="hud-cargo-chip" style="display:none;">
              <span class="hud-chip-label">Ładunek</span>
              <span id="hud-cargo-text">Brak</span>
            </div>
          </div>

          <div class="hud-top-right">
            <div class="orbit-hint">Przeciągnij myszą, aby obrócić 3D • Scroll: zoom</div>
            <button id="btn-reset-camera" class="cam-reset-btn" type="button">Resetuj kamerę</button>
          </div>

          <div class="outcome-banner" id="outcome-banner" role="status"></div>
        </section>
      </main>

      <!-- Campaign Modal -->
      <div class="modal-backdrop" id="campaign-backdrop">
        <div class="campaign-modal" role="dialog" aria-modal="true" aria-label="Wybór misji">
          <div class="modal-head">
            <h2>Kampania Misji — 5 Rozdziałów</h2>
            <button id="btn-close-campaign" class="modal-close" type="button" aria-label="Zamknij">×</button>
          </div>
          <div class="campaign-body" id="campaign-body"></div>
        </div>
      </div>

      <!-- Auth Modal (Login + Password ONLY) -->
      <div class="auth-overlay" id="auth-overlay">
        <div class="auth-card" role="dialog" aria-modal="true" aria-label="Logowanie">
          <div class="auth-brand">
            <div class="brand-mark">D3</div>
            <div class="brand-title">DRON<span>//CODE</span></div>
          </div>
          <p class="auth-sub">Zaloguj się lub utwórz konto, aby zapisywać swój kod i gwiazdki.</p>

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
              <input id="auth-password" type="password" autocomplete="current-password" placeholder="••••••••" required />
            </div>
            <p class="auth-error" id="auth-error"></p>
            <button id="auth-submit" class="btn-primary auth-submit" type="submit">Zaloguj się</button>
          </form>

          <div class="auth-footer">
            <span>Tryb lokalny (HTML) • gotowe pod serwer</span>
            <button id="btn-demo-login" class="demo-btn" type="button">Konto Demo</button>
          </div>
        </div>
      </div>
    `;

    this.missionBtnEl = this.root.querySelector('#btn-mission-picker')!;
    for (const l of LANGUAGES) {
      this.langBtns.set(l.id, this.root.querySelector(`#lang-btn-${l.id}`)!);
    }
    this.userPillEl = this.root.querySelector('#user-pill')!;
    this.briefChapterEl = this.root.querySelector('#brief-chapter')!;
    this.briefTargetsEl = this.root.querySelector('#brief-targets')!;
    this.briefDescEl = this.root.querySelector('#brief-desc')!;
    this.hintBoxEl = this.root.querySelector('#hint-box')!;
    this.fileLabelEl = this.root.querySelector('#editor-file-label')!;
    this.apiDrawerEl = this.root.querySelector('#api-drawer')!;
    this.consoleBodyEl = this.root.querySelector('#console-body')!;
    this.runBtnEl = this.root.querySelector('#btn-run')!;
    this.pauseBtnEl = this.root.querySelector('#btn-pause')!;
    this.stepBtnEl = this.root.querySelector('#btn-step')!;
    this.hudDirEl = this.root.querySelector('#hud-dir')!;
    this.hudStepsEl = this.root.querySelector('#hud-steps')!;
    this.hudBatteryChipEl = this.root.querySelector('#hud-battery-chip')!;
    this.hudBatteryTextEl = this.root.querySelector('#hud-battery-text')!;
    this.hudBatteryFillEl = this.root.querySelector('#hud-battery-fill')!;
    this.hudCargoChipEl = this.root.querySelector('#hud-cargo-chip')!;
    this.hudCargoTextEl = this.root.querySelector('#hud-cargo-text')!;
    this.outcomeBannerEl = this.root.querySelector('#outcome-banner')!;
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
    // Language Switcher
    for (const [langId, btn] of this.langBtns) {
      btn.addEventListener('click', () => this.selectLanguage(langId));
    }

    // Execution Buttons
    this.runBtnEl.addEventListener('click', () => this.runMission(false));
    this.pauseBtnEl.addEventListener('click', () => this.togglePause());
    this.stepBtnEl.addEventListener('click', () => this.handleStep());
    this.root.querySelector('#btn-reset-sim')!.addEventListener('click', () => this.resetSimulation());

    // Speed buttons
    this.root.querySelectorAll<HTMLButtonElement>('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.speed = Number(btn.dataset.speed ?? '1');
        this.scene.setSpeed(this.speed);
        this.root.querySelectorAll('.speed-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
      });
    });

    // Camera reset
    this.root.querySelector('#btn-reset-camera')!.addEventListener('click', () => {
      this.scene.resetCamera();
    });

    // Hint toggle
    this.root.querySelector('#btn-toggle-hint')!.addEventListener('click', () => {
      this.hintBoxEl.classList.toggle('is-open');
    });

    // API drawer toggle
    this.root.querySelector('#btn-api-toggle')!.addEventListener('click', () => {
      this.apiDrawerEl.classList.toggle('is-open');
    });

    // Reset code to template
    this.root.querySelector('#btn-reset-code')!.addEventListener('click', () => {
      const template = this.currentLevel.starterCode[this.currentLang];
      this.editor.setValue(template);
      if (this.user) {
        authStorage.saveCodeDraft(this.user.username, this.currentLevel.id, this.currentLang, template);
      }
      this.resetSimulation();
    });

    // Clear console
    this.root.querySelector('#btn-clear-console')!.addEventListener('click', () => {
      this.consoleBodyEl.innerHTML = '';
    });

    // Campaign modal open/close
    const openCampaign = () => {
      this.renderCampaignModal();
      this.campaignBackdropEl.classList.add('is-open');
    };
    this.missionBtnEl.addEventListener('click', openCampaign);
    this.root.querySelector('#btn-open-campaign-inline')!.addEventListener('click', openCampaign);
    this.root.querySelector('#btn-close-campaign')!.addEventListener('click', () => {
      this.campaignBackdropEl.classList.remove('is-open');
    });
    this.campaignBackdropEl.addEventListener('click', (e) => {
      if (e.target === this.campaignBackdropEl) {
        this.campaignBackdropEl.classList.remove('is-open');
      }
    });

    // Auth modal events
    this.authTabLogin.addEventListener('click', () => this.setAuthMode('login'));
    this.authTabRegister.addEventListener('click', () => this.setAuthMode('register'));

    this.root.querySelector('#auth-form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitAuth();
    });

    this.root.querySelector('#btn-demo-login')!.addEventListener('click', () => {
      const res = authStorage.login('pilot', 'pilot123');
      if (res.ok) {
        this.onAuthenticated(res.profile);
      }
    });

    this.root.querySelector('#btn-logout')!.addEventListener('click', () => {
      authStorage.logout();
      this.user = null;
      this.updateUserHeader();
      this.openAuthOverlay(true);
    });

    // Workspace vertical splitter drag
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
      const pct = Math.min(65, Math.max(28, (e.clientX / window.innerWidth) * 100));
      paneLeft.style.width = `${pct}%`;
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('is-dragging');
      document.body.style.userSelect = '';
    });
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

    // Open first uncompleted level (or level 1)
    const nextUnfinished =
      CAMPAIGN_LEVELS.find((lvl) => !profile.progress[lvl.id]?.completed) ?? CAMPAIGN_LEVELS[0];
    this.loadLevel(nextUnfinished);
  }

  private updateUserHeader(): void {
    const nameEl = this.userPillEl.querySelector('#user-display-name')!;
    const starsEl = this.userPillEl.querySelector('#user-stars-total')!;
    if (!this.user) {
      nameEl.textContent = 'Gość';
      starsEl.textContent = `★ 0/${CAMPAIGN_LEVELS.length * 3}`;
      return;
    }
    const totalStars = Object.values(this.user.progress).reduce((acc, p) => acc + (p.stars ?? 0), 0);
    nameEl.textContent = this.user.username;
    starsEl.textContent = `★ ${totalStars}/${CAMPAIGN_LEVELS.length * 3}`;
  }

  // --- Level & Language Management ---

  private selectLanguage(lang: LanguageId): void {
    if (this.currentLang === lang) return;
    // Save draft for old language first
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
    this.fileLabelEl.innerHTML = `<strong>mission_${this.currentLevel.number.replace('.', '_')}${meta.fileExt}</strong><span>Ctrl+Enter aby uruchomić</span>`;
    this.editor.setLanguage(this.currentLang);
    this.renderApiDrawer();
  }

  private renderApiDrawer(): void {
    const snippets = getApiSnippets(this.currentLang);
    this.apiDrawerEl.innerHTML = `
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
    this.apiDrawerEl.querySelectorAll<HTMLButtonElement>('.api-item').forEach((btn) => {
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

    // Update topbar & briefing
    this.root.querySelector('#topbar-level-num')!.textContent = level.number;
    this.root.querySelector('#topbar-level-name')!.textContent = level.title;
    this.briefChapterEl.textContent = `Rozdział ${level.chapter} — ${level.chapterTitle}`;
    this.briefDescEl.textContent = level.briefing;
    this.briefTargetsEl.innerHTML = `
      <span><span class="star-icon">★★</span> ≤ ${level.stars.maxSteps} kroków</span>
      <span><span class="star-icon">★★★</span> ≤ ${level.stars.maxLines} linii</span>
    `;
    this.hintBoxEl.textContent = `Podpowiedź: ${level.hint}`;
    this.hintBoxEl.classList.remove('is-open');

    this.syncLanguageUI();
    this.loadEditorCodeForCurrentLevel();

    const freshSim = new DroneSimulator(level);
    const snap = freshSim.getSnapshot();
    this.scene.loadLevel(level, snap);
    this.updateHud(snap);
    this.updatePlaybackButtons();

    this.consoleBodyEl.innerHTML = '';
    this.appendConsole('info', `Załadowano misję ${level.number}: ${level.title}. Napisz kod i kliknij Uruchom.`);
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
        <h3 class="chapter-heading">Rozdział ${chNum} — ${ch.title}</h3>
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
      this.appendConsole('success', ev.message ?? 'Misja zaliczona!');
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
    this.hudStepsEl.textContent = String(snap.steps);

    if (snap.maxBattery !== null) {
      this.hudBatteryChipEl.style.display = 'inline-flex';
      const pct = Math.max(0, Math.min(100, (snap.battery / snap.maxBattery) * 100));
      this.hudBatteryTextEl.textContent = `${snap.battery}/${snap.maxBattery}`;
      this.hudBatteryFillEl.style.width = `${pct}%`;
      this.hudBatteryFillEl.classList.toggle('is-low', pct <= 25);
      this.hudBatteryFillEl.classList.toggle('is-mid', pct > 25 && pct <= 55);
    } else {
      this.hudBatteryTextEl.textContent = '100%';
      this.hudBatteryFillEl.style.width = '100%';
      this.hudBatteryFillEl.classList.remove('is-low', 'is-mid');
    }

    if (snap.packages.length > 0) {
      this.hudCargoChipEl.style.display = 'inline-flex';
      const delivered = snap.packages.filter((p) => p.delivered).length;
      const carry = snap.carryingId ? `Niesie #${snap.carryingId} • ` : '';
      this.hudCargoTextEl.textContent = `${carry}${delivered}/${snap.packages.length}`;
    } else {
      this.hudCargoChipEl.style.display = 'none';
    }
  }

  private appendConsole(kind: 'log' | 'info' | 'error' | 'success', msg: string): void {
    const row = document.createElement('div');
    row.className = `log-line${kind === 'error' ? ' is-error' : kind === 'success' ? ' is-success' : kind === 'info' ? ' is-info' : ''}`;
    const prefix = kind === 'error' ? '[ERR]' : kind === 'success' ? '[OK ]' : kind === 'info' ? '[SYS]' : '[LOG]';
    row.innerHTML = `<span class="log-tag">${prefix}</span><span></span>`;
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
        ? 'Perfekcyjny wynik — maksymalna liczba gwiazdek za zwięzłość i optymalną trasę!'
        : result.starsEarned === 2
        ? 'Świetny lot! Skróć nieco kod, aby zdobyć 3. gwiazdkę.'
        : 'Cel osiągnięty! Zoptymalizuj trasę i kod, aby zdobyć więcej gwiazdek.';
    const outcomeCopy = result.success ? winDetail : (result.outcomeReason ?? '');

    this.outcomeBannerEl.innerHTML = `
      <div class="outcome-header">
        <h3 class="outcome-title ${result.success ? 'is-win' : 'is-fail'}">
          ${result.success ? 'Misja ukończona!' : 'Misja nieudana'}
        </h3>
        <div class="outcome-stars">${starsHtml}</div>
      </div>
      <p class="outcome-msg">${outcomeCopy}</p>
      <div class="outcome-stats">
        <span>Kroki: <strong>${result.stepsUsed}</strong> / ${this.currentLevel.stars.maxSteps}</span>
        <span>Linie kodu: <strong>${result.codeLines}</strong> / ${this.currentLevel.stars.maxLines}</span>
      </div>
      <div class="outcome-actions">
        <button id="btn-outcome-retry" class="btn-secondary" type="button">Popraw kod</button>
        ${
          result.success && nextLevel
            ? `<button id="btn-outcome-next" class="btn-primary" type="button">Następna misja (${nextLevel.number}) →</button>`
            : ''
        }
      </div>
    `;

    this.outcomeBannerEl.classList.add('is-visible');
    this.outcomeBannerEl.querySelector('#btn-outcome-retry')!.addEventListener('click', () => {
      this.resetSimulation();
    });
    const nextBtn = this.outcomeBannerEl.querySelector('#btn-outcome-next');
    if (nextBtn && nextLevel) {
      nextBtn.addEventListener('click', () => this.loadLevel(nextLevel));
    }
  }

  private hideOutcome(): void {
    this.outcomeBannerEl.classList.remove('is-visible');
  }
}

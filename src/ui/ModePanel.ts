import {
  AutograderCaseResult,
  AutograderReport,
  DroneSkillId,
  DroneUpgradeId,
  DuelKind,
  DuelReport,
  EcoScoreBreakdown,
  FarmContractKind,
  FarmContractReward,
  FarmProfileState,
  GameModeId,
  LanguageId,
  LevelDef,
  SensorFaultRule,
} from '../types';
import { computeLineDiff, getBugHuntChallenge, getGameModeMeta } from '../modes/catalog';
import { FAULT_PRESETS, FaultPresetId, getDefensiveCodingHint } from '../modes/faults';
import { RCAction } from '../modes/rcRecorder';
import {
  computeUpgradeBonuses,
  DRONE_SKILLS,
  DRONE_UPGRADES,
  getUpgradeNextCost,
} from '../modes/farmUpgrades';

export interface ModePanelCallbacks {
  onLoadBugHuntCode: () => void;
  onFaultPresetChange: (preset: FaultPresetId) => void;
  onAutograderPreviewCase: (testCase: AutograderCaseResult) => void;
  onDuelKindChange: (kind: DuelKind) => void;
  onDuelRivalScriptChange: (code: string) => void;
  onDuelResetBot: () => void;
  onRcAction: (action: RCAction) => void;
  onRcTakeover: () => void;
  onRcUndo: () => void;
  onRcReset: () => void;
  onRcGenerateCode: () => void;
  onFarmKindChange: (kind: FarmContractKind) => void;
  onFarmSubTabChange: (tab: 'contract' | 'shop') => void;
  onFarmNextContract: () => void;
  onFarmBuyUpgrade: (id: DroneUpgradeId) => void;
  onFarmBuySkill: (id: DroneSkillId) => void;
}

export interface ModePanelState {
  mode: GameModeId;
  level: LevelDef;
  lang: LanguageId;
  classroomMode: boolean;
  currentCode: string;
  // Bug Hunt
  bugHuntOriginalCode: string;
  // Fault Injection
  faultPreset: FaultPresetId;
  activeFaults: SensorFaultRule[];
  faultStats?: { triggered: number; mitigated: number };
  // Autograder
  autograderReport: AutograderReport | null;
  activeAutograderCaseId: string | null;
  // Duel / Relay
  duelKind: DuelKind;
  rivalScript: string;
  duelReport: DuelReport | null;
  // RC / Teach-by-Demo
  rcActionsCount: number;
  rcOverrideTurn?: number;
  rcCanTakeover: boolean;
  rcLastStatus: string;
  // Eco / Time-Attack
  ecoScore: EcoScoreBreakdown | null;
  ecoGhostLabel: string;
  // Farm & Contracts + Upgrades Shop
  farmKind: FarmContractKind;
  farmSubTab: 'contract' | 'shop';
  farmState: FarmProfileState;
  farmReward: FarmContractReward | null;
  farmStatusMsg: string;
}

const SVG_UP = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3"/><path d="M4 7l4-4 4 4"/></svg>`;
const SVG_LEFT = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8H4"/><path d="M8 4L4 8l4 4"/></svg>`;
const SVG_RIGHT = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h8"/><path d="M8 4l4 4-4 4"/></svg>`;

/**
 * Contextual drawer docked inside the left workspace pane whenever an alternative
 * DronLab game mode (Bug Hunt, Fault Injection, Autograder, Duel/Relay, RC, Eco, Farm & Shop) is active.
 */
export class ModePanel {
  private root: HTMLElement;
  private callbacks: ModePanelCallbacks;
  private showDiff = false;
  private showRivalEditor = false;
  private lastState: ModePanelState | null = null;

  constructor(container: HTMLElement, callbacks: ModePanelCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('section');
    this.root.id = 'mode-panel';
    this.root.className = 'mode-panel hidden';
    this.root.setAttribute('aria-label', 'Panel aktywnego trybu gry');
    container.appendChild(this.root);
  }

  getElement(): HTMLElement {
    return this.root;
  }

  render(state: ModePanelState): void {
    this.lastState = state;
    if (state.mode === 'campaign') {
      this.root.classList.add('hidden');
      this.root.innerHTML = '';
      return;
    }

    this.root.classList.remove('hidden');
    this.root.classList.toggle('is-farm-shop', state.mode === 'farm' && state.farmSubTab === 'shop');
    const meta = getGameModeMeta(state.mode);
    let bodyHtml = '';

    switch (state.mode) {
      case 'bughunt':
        bodyHtml = this.renderBugHunt(state);
        break;
      case 'fault':
        bodyHtml = this.renderFault(state);
        break;
      case 'autograder':
        bodyHtml = this.renderAutograder(state);
        break;
      case 'duel':
        bodyHtml = this.renderDuel(state);
        break;
      case 'rc':
        bodyHtml = this.renderRc(state);
        break;
      case 'eco':
        bodyHtml = this.renderEco(state);
        break;
      case 'farm':
        bodyHtml = this.renderFarm(state);
        break;
    }

    this.root.innerHTML = `
      <div class="mp-head">
        <div class="mp-title-row">
          <span class="mp-mode-badge">${this.esc(meta.shortLabel)}</span>
          <span class="mp-title-text">${this.esc(meta.label)}</span>
        </div>
        <span class="mp-subtitle">${this.esc(meta.objective)}</span>
      </div>
      <div class="mp-body">${bodyHtml}</div>
    `;

    this.bindHandlers(state);
  }

  private renderBugHunt(state: ModePanelState): string {
    const ch = getBugHuntChallenge(state.level, state.lang);
    const diffLines = this.showDiff ? computeLineDiff(state.bugHuntOriginalCode, state.currentCode) : [];
    const addedCount = diffLines.filter((d) => d.type === 'add').length;
    const removedCount = diffLines.filter((d) => d.type === 'del').length;

    return `
      <div class="mp-row mp-row-between">
        <div class="mp-info-block">
          <div class="mp-strong">${this.esc(ch.title)}</div>
          <div class="mp-muted">Kategoria: ${this.esc(ch.bugCategory)}</div>
        </div>
        <div class="mp-actions">
          <button type="button" class="mp-btn" id="mp-bh-load">Załaduj zepsuty kod</button>
          <button type="button" class="mp-btn${this.showDiff ? ' is-active' : ''}" id="mp-bh-diff">
            ${this.showDiff ? 'Ukryj diff' : 'Podgląd diff'}
          </button>
        </div>
      </div>
      ${
        !state.classroomMode
          ? `<div class="mp-hint">${this.esc(ch.hint)}</div>`
          : `<div class="mp-muted">Tryb Klasa: wskazówki diagnostyczne ukryte.</div>`
      }
      ${
        this.showDiff
          ? `
        <div class="mp-diff-wrap">
          <div class="mp-diff-summary">Zmiany względem oryginału: +${addedCount} dodanych, -${removedCount} usuniętych</div>
          <div class="mp-diff-box" role="region" aria-label="Porównanie kodu z oryginałem">
            ${diffLines
              .map((d) => {
                const sign = d.type === 'add' ? '+' : d.type === 'del' ? '-' : ' ';
                const ln = d.type === 'del' ? d.oldLine ?? '' : d.newLine ?? '';
                return `<div class="mp-diff-line is-${d.type}"><span class="mp-diff-ln">${ln}</span><span class="mp-diff-sign">${sign}</span><code>${this.esc(d.text || ' ')}</code></div>`;
              })
              .join('')}
          </div>
        </div>
      `
          : ''
      }
    `;
  }

  private renderFault(state: ModePanelState): string {
    const triggered = state.faultStats?.triggered ?? 0;
    const mitigated = state.faultStats?.mitigated ?? 0;
    return `
      <div class="mp-row mp-row-between">
        <label class="mp-inline-label">
          Profil awarii:
          <select id="mp-fault-preset" class="mp-select" aria-label="Profil awarii czujników">
            ${FAULT_PRESETS.map(
              (p) =>
                `<option value="${p.id}"${p.id === state.faultPreset ? ' selected' : ''}>${this.esc(p.label)}</option>`
            ).join('')}
          </select>
        </label>
        <div class="mp-stat-chips">
          <span class="mp-chip is-warn">Zakłócenia: ${triggered}</span>
          <span class="mp-chip is-ok">Zweryfikowane: ${mitigated}</span>
        </div>
      </div>
      <ul class="mp-rule-list">
        ${state.activeFaults
          .map(
            (r) =>
              `<li><strong>${this.esc(r.sensor)}</strong> (co ${r.everyNTurns} t., od T${r.startTurn}): ${this.esc(r.description)}</li>`
          )
          .join('')}
      </ul>
      ${!state.classroomMode ? `<div class="mp-hint">${this.esc(getDefensiveCodingHint(state.activeFaults))}</div>` : ''}
    `;
  }

  private renderAutograder(state: ModePanelState): string {
    const rep = state.autograderReport;
    if (!rep) {
      return `
        <div class="mp-row mp-row-between">
          <span class="mp-muted">Kliknij „Uruchom”, aby przetestować kod na pakiecie 5 wariantów (jawnych i ukrytych).</span>
        </div>
      `;
    }

    const gradeCls = rep.passed === rep.total ? 'is-ok' : rep.passed >= Math.ceil(rep.total * 0.6) ? 'is-warn' : 'is-err';
    return `
      <div class="mp-row mp-row-between">
        <div class="mp-stat-chips">
          <span class="mp-chip ${gradeCls}">Ocena: ${this.esc(rep.grade)}</span>
          <span class="mp-chip">Zaliczone: ${rep.passed}/${rep.total} (${rep.scorePct}%)</span>
        </div>
        <span class="mp-muted">Kliknij „Podgląd 3D”, aby obejrzeć dowolny wariant.</span>
      </div>
      <div class="mp-ag-list">
        ${rep.cases
          .map((c) => {
            const activeCls = state.activeAutograderCaseId === c.id ? ' is-selected' : '';
            const statusCls = c.success ? 'is-ok' : 'is-err';
            return `
              <div class="mp-ag-row${activeCls}">
                <div class="mp-ag-main">
                  <span class="mp-chip ${statusCls}">${c.success ? 'PASS' : 'FAIL'}</span>
                  <span class="mp-ag-label">${this.esc(c.label)}</span>
                  ${c.hidden ? '<span class="mp-tag">Ukryty</span>' : ''}
                </div>
                <div class="mp-ag-meta">
                  <span class="mp-ag-reason" title="${this.esc(c.reason)}">${this.esc(c.reason)}</span>
                  <button type="button" class="mp-btn mp-btn-xs" data-ag-preview="${this.esc(c.id)}">Podgląd 3D</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  private renderDuel(state: ModePanelState): string {
    const rep = state.duelReport;
    const rivalLabel = state.duelKind === 'relay' ? 'Zwiadowca A (otwiera bramy i skanuje)' : 'Bot Rywal (wyścig do G)';
    return `
      <div class="mp-row mp-row-between">
        <div class="mp-seg" role="group" aria-label="Wariant pojedynku">
          <button type="button" class="mp-seg-btn${state.duelKind === 'race' ? ' is-active' : ''}" data-duel-kind="race">Wyścig</button>
          <button type="button" class="mp-seg-btn${state.duelKind === 'relay' ? ' is-active' : ''}" data-duel-kind="relay">Sztafeta</button>
        </div>
        <div class="mp-actions">
          <button type="button" class="mp-btn${this.showRivalEditor ? ' is-active' : ''}" id="mp-duel-toggle-code">
            ${this.showRivalEditor ? 'Ukryj skrypt 2' : 'Edytuj skrypt 2'}
          </button>
          <button type="button" class="mp-btn" id="mp-duel-reset-bot">Domyślny bot</button>
        </div>
      </div>
      <div class="mp-muted">
        ${
          state.duelKind === 'relay'
            ? 'Sztafeta: niebieski Zwiadowca A startuje pierwszy (otwiera bramy S i skanuje Z), a Twój dron B kończy misję.'
            : 'Wyścig: niebieski dron Rywala leci równolegle na planszy 3D. Wygrywa mniejsza liczba kroków i zużytej energii.'
        }
      </div>
      ${
        rep
          ? `
        <div class="mp-duel-score ${rep.winner === 'player' || rep.winner === 'coop_win' ? 'is-ok' : 'is-warn'}">
          <div class="mp-strong">${this.esc(rep.summary)}</div>
          <div class="mp-stat-chips">
            <span class="mp-chip">Gracz: ${rep.playerSteps} kr. / ${rep.playerEnergy} bat.</span>
            <span class="mp-chip">${state.duelKind === 'relay' ? 'Zwiadowca' : 'Rywal'}: ${rep.rivalSteps} kr. / ${rep.rivalEnergy} bat.</span>
          </div>
        </div>
      `
          : ''
      }
      ${
        this.showRivalEditor
          ? `
        <div class="mp-rival-box">
          <label class="mp-muted" for="mp-rival-textarea">${this.esc(rivalLabel)} (Python):</label>
          <textarea id="mp-rival-textarea" class="mp-rival-textarea" spellcheck="false" rows="6">${this.esc(state.rivalScript)}</textarea>
        </div>
      `
          : ''
      }
    `;
  }

  private renderRc(state: ModePanelState): string {
    const overrideInfo =
      state.rcOverrideTurn !== undefined
        ? `<span class="mp-chip is-warn">Przejęcie od T${state.rcOverrideTurn}</span>`
        : `<span class="mp-chip">Start od T0</span>`;
    return `
      <div class="mp-row mp-row-between">
        <div class="mp-stat-chips">
          ${overrideInfo}
          <span class="mp-chip">Nagrane akcje: ${state.rcActionsCount}</span>
        </div>
        <div class="mp-actions">
          <button type="button" class="mp-btn" id="mp-rc-takeover"${state.rcCanTakeover ? '' : ' disabled'} title="Przejmij stery od aktualnej tury z osi czasu">
            Przejmij stery
          </button>
          <button type="button" class="mp-btn" id="mp-rc-undo"${state.rcActionsCount === 0 ? ' disabled' : ''}>Cofnij</button>
          <button type="button" class="mp-btn" id="mp-rc-reset">Reset RC</button>
        </div>
      </div>
      <div class="mp-rc-controls">
        <div class="mp-rc-dpad" role="group" aria-label="Sterowanie ruchem drona">
          <button type="button" class="mp-rc-btn" data-rc-act="turn_left" title="Skręt w lewo (A / Strzałka w lewo)">${SVG_LEFT} Lewo</button>
          <button type="button" class="mp-rc-btn is-primary" data-rc-act="move" title="Lot naprzód (W / Strzałka w górę)">${SVG_UP} Naprzód</button>
          <button type="button" class="mp-rc-btn" data-rc-act="turn_right" title="Skręt w prawo (D / Strzałka w prawo)">Prawo ${SVG_RIGHT}</button>
        </div>
        <div class="mp-rc-actions" role="group" aria-label="Akcje specjalne drona">
          <button type="button" class="mp-btn mp-btn-xs" data-rc-act="pickup" title="Podnieś (P)">Podnieś</button>
          <button type="button" class="mp-btn mp-btn-xs" data-rc-act="drop" title="Odłóż (O)">Odłóż</button>
          <button type="button" class="mp-btn mp-btn-xs" data-rc-act="activate" title="Przełącznik (E)">Aktywuj</button>
          <button type="button" class="mp-btn mp-btn-xs" data-rc-act="charge" title="Ładuj (C)">Ładuj</button>
          <button type="button" class="mp-btn mp-btn-xs" data-rc-act="scan" title="Skanuj (X)">Skanuj</button>
          <button type="button" class="mp-btn mp-btn-xs" data-rc-act="wait" title="Czekaj (Spacja)">Czekaj</button>
        </div>
      </div>
      <div class="mp-row mp-row-between">
        <span class="mp-muted">${this.esc(state.rcLastStatus || 'Użyj strzałek/WASD lub przycisków powyżej, potem wygeneruj kod.')}</span>
        <button type="button" class="mp-btn is-accent" id="mp-rc-gen"${state.rcActionsCount === 0 ? ' disabled' : ''}>
          Generuj kod (z pętlami)
        </button>
      </div>
    `;
  }

  private renderEco(state: ModePanelState): string {
    const target = state.level.modeRules?.ecoTargetScore ?? 850;
    const eco = state.ecoScore;
    return `
      <div class="mp-row mp-row-between">
        <div class="mp-stat-chips">
          <span class="mp-chip">Cel Eco: ${target} pkt</span>
          <span class="mp-chip is-ok">Duch 3D: ${this.esc(state.ecoGhostLabel)}</span>
        </div>
        ${
          eco
            ? `<span class="mp-chip ${eco.beatTarget ? 'is-ok' : 'is-warn'}">Wynik: ${eco.total} pkt (Ocena ${eco.grade})</span>`
            : `<span class="mp-muted">Uruchom program, aby ścigać się z duchem 3D.</span>`
        }
      </div>
      ${
        eco
          ? `
        <div class="mp-eco-grid">
          <div class="mp-eco-cell"><span>Kroki</span><strong>+${eco.stepScore}</strong></div>
          <div class="mp-eco-cell"><span>Energia</span><strong>+${eco.energyScore}</strong></div>
          <div class="mp-eco-cell"><span>Ryzyko</span><strong>+${eco.riskBonus}</strong></div>
          <div class="mp-eco-cell"><span>Suma</span><strong>${eco.total}</strong></div>
        </div>
      `
          : `<div class="mp-hint">Bonus ryzyka: +45 pkt za przelot przez prąd powietrza, laser tuż przed strzałem lub bramę czasową z małym zapasem tur.</div>`
      }
    `;
  }

  private renderFarm(state: ModePanelState): string {
    const farm = state.farmState;
    const bonuses = computeUpgradeBonuses(farm);
    const tier = state.farmKind === 'harvest' ? farm.harvestTier : farm.courierTier;
    const reward = state.farmReward;

    const headerBar = `
      <div class="mp-row mp-row-between">
        <div class="mp-stat-chips">
          <span class="mp-chip is-ok">Kredyty: ${farm.credits} pkt</span>
          <span class="mp-chip">Zlecenia: ${farm.contractsCompleted}</span>
          <span class="mp-chip">Udźwig: ${bonuses.cargoCapacity} szt.</span>
          <span class="mp-chip">Bateria: +${bonuses.batteryBonus}</span>
        </div>
        <div class="mp-seg" role="group" aria-label="Widok trybu Farma">
          <button type="button" class="mp-seg-btn${state.farmSubTab === 'contract' ? ' is-active' : ''}" data-farm-tab="contract">Kontrakt</button>
          <button type="button" class="mp-seg-btn${state.farmSubTab === 'shop' ? ' is-active' : ''}" data-farm-tab="shop">Sklep ulepszeń</button>
        </div>
      </div>
    `;

    if (state.farmSubTab === 'shop') {
      const upgradeCards = DRONE_UPGRADES.map((u) => {
        const lvl = farm.upgrades[u.id] ?? 0;
        const nextCost = getUpgradeNextCost(u.id, lvl);
        const isMax = nextCost === null;
        const canBuy = !isMax && farm.credits >= nextCost;
        const pips = Array.from({ length: u.maxLevel }, (_, i) =>
          `<span class="mp-pip${i < lvl ? ' is-filled' : ''}"></span>`
        ).join('');
        return `
          <div class="mp-shop-card">
            <div class="mp-shop-top">
              <strong class="mp-shop-name">${this.esc(u.name)}</strong>
              <span class="mp-tag">${this.esc(u.effectLabel(lvl))}</span>
            </div>
            <div class="mp-shop-desc">${this.esc(u.shortDesc)}</div>
            <div class="mp-shop-foot">
              <div class="mp-pips" aria-label="Poziom ${lvl} z ${u.maxLevel}">${pips}</div>
              <button
                type="button"
                class="mp-btn mp-btn-xs${canBuy ? ' is-accent' : ''}"
                data-buy-upgrade="${u.id}"
                ${isMax || !canBuy ? ' disabled' : ''}
              >${isMax ? 'MAX' : `Kup (${nextCost} pkt)`}</button>
            </div>
          </div>
        `;
      }).join('');

      const skillCards = DRONE_SKILLS.map((sk) => {
        const unlocked = farm.skills.includes(sk.id);
        const canBuy = !unlocked && farm.credits >= sk.cost;
        const cmd =
          state.lang === 'java' || state.lang === 'javascript'
            ? sk.commandJs
            : state.lang === 'c'
            ? sk.commandPy.replace('drone.', 'drone_')
            : sk.commandPy;
        return `
          <div class="mp-shop-card${unlocked ? ' is-unlocked' : ''}">
            <div class="mp-shop-top">
              <strong class="mp-shop-name">${this.esc(sk.name)}</strong>
              <code class="mp-skill-cmd">${this.esc(cmd)}</code>
            </div>
            <div class="mp-shop-desc">${this.esc(sk.shortDesc)}</div>
            <div class="mp-shop-foot">
              <span class="mp-chip${unlocked ? ' is-ok' : ''}">${unlocked ? 'Odblokowana' : `${sk.cost} pkt`}</span>
              <button
                type="button"
                class="mp-btn mp-btn-xs${canBuy ? ' is-accent' : ''}"
                data-buy-skill="${sk.id}"
                ${unlocked || !canBuy ? ' disabled' : ''}
              >${unlocked ? 'Aktywna' : `Odblokuj`}</button>
            </div>
          </div>
        `;
      }).join('');

      return `
        ${headerBar}
        ${state.farmStatusMsg ? `<div class="mp-hint">${this.esc(state.farmStatusMsg)}</div>` : ''}
        <div class="mp-shop-section-title">Ulepszenia pasywne drona (działają w trybie Farma)</div>
        <div class="mp-shop-grid">${upgradeCards}</div>
        <div class="mp-shop-section-title">Umiejętności aktywne (nowe komendy dla skryptu i bloczków)</div>
        <div class="mp-shop-grid">${skillCards}</div>
      `;
    }

    const activeSkillsText =
      bonuses.unlockedSkills.length > 0
        ? DRONE_SKILLS.filter((s) => bonuses.unlockedSkills.includes(s.id))
            .map((s) => (state.lang === 'java' || state.lang === 'javascript' ? s.commandJs : s.commandPy))
            .join(', ')
        : 'Brak — odblokuj w zakładce Sklep ulepszeń';

    const rewardHtml = reward
      ? `
        <div class="mp-duel-score is-ok">
          <div class="mp-strong">Kontrakt ukończony: +${reward.totalCredits} pkt (Saldo: ${reward.newBalance} pkt)</div>
          <div class="mp-stat-chips">
            <span class="mp-chip">Baza: +${reward.baseCredits}</span>
            <span class="mp-chip">Ładunek: +${reward.cargoBonus}</span>
            ${reward.scanBonus > 0 ? `<span class="mp-chip">Nawadnianie: +${reward.scanBonus}</span>` : ''}
            ${reward.efficiencyBonus > 0 ? `<span class="mp-chip is-ok">Tempo: +${reward.efficiencyBonus}</span>` : ''}
            ${reward.multiplier > 1 ? `<span class="mp-chip is-ok">Premia x${reward.multiplier.toFixed(2)}</span>` : ''}
          </div>
        </div>
      `
      : '';

    return `
      ${headerBar}
      <div class="mp-row mp-row-between">
        <div class="mp-seg" role="group" aria-label="Rodzaj kontraktu">
          <button type="button" class="mp-seg-btn${state.farmKind === 'harvest' ? ' is-active' : ''}" data-farm-kind="harvest">Agro-Farma (Uprawa)</button>
          <button type="button" class="mp-seg-btn${state.farmKind === 'courier' ? ' is-active' : ''}" data-farm-kind="courier">Kurier Express (Paczki)</button>
        </div>
        <div class="mp-actions">
          <span class="mp-chip is-warn">Poziom ${tier}</span>
          <button type="button" class="mp-btn" id="mp-farm-next">Załaduj aktualny kontrakt</button>
        </div>
      </div>
      <div class="mp-muted">
        ${
          state.farmKind === 'harvest'
            ? 'Zlecenie Agro-Farma: nawodnij strefy Z (water()/scan()), zbierz plony P (harvest()/pickup()) do silosu D i wyląduj na G.'
            : 'Zlecenie Kurier Express: zbierz przesyłki (w tym delikatne i ciężkie), dostarcz je do strefy D i wróć na bazę G.'
        }
      </div>
      <div class="mp-hint">Aktywne umiejętności: <strong>${this.esc(activeSkillsText)}</strong></div>
      ${state.farmStatusMsg ? `<div class="mp-muted">${this.esc(state.farmStatusMsg)}</div>` : ''}
      ${rewardHtml}
    `;
  }

  private bindHandlers(state: ModePanelState): void {
    // Bug Hunt
    this.root.querySelector('#mp-bh-load')?.addEventListener('click', () => {
      this.callbacks.onLoadBugHuntCode();
    });
    this.root.querySelector('#mp-bh-diff')?.addEventListener('click', () => {
      this.showDiff = !this.showDiff;
      if (this.lastState) this.render(this.lastState);
    });

    // Fault Injection
    this.root.querySelector<HTMLSelectElement>('#mp-fault-preset')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value as FaultPresetId;
      this.callbacks.onFaultPresetChange(val);
    });

    // Autograder 3D preview
    this.root.querySelectorAll<HTMLButtonElement>('[data-ag-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.agPreview;
        const found = state.autograderReport?.cases.find((c) => c.id === id);
        if (found) this.callbacks.onAutograderPreviewCase(found);
      });
    });

    // Duel / Relay
    this.root.querySelectorAll<HTMLButtonElement>('[data-duel-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.duelKind as DuelKind;
        this.callbacks.onDuelKindChange(kind);
      });
    });
    this.root.querySelector('#mp-duel-toggle-code')?.addEventListener('click', () => {
      this.showRivalEditor = !this.showRivalEditor;
      if (this.lastState) this.render(this.lastState);
    });
    this.root.querySelector('#mp-duel-reset-bot')?.addEventListener('click', () => {
      this.callbacks.onDuelResetBot();
    });
    this.root.querySelector<HTMLTextAreaElement>('#mp-rival-textarea')?.addEventListener('input', (e) => {
      this.callbacks.onDuelRivalScriptChange((e.target as HTMLTextAreaElement).value);
    });

    // RC / Teach-by-Demo
    this.root.querySelectorAll<HTMLButtonElement>('[data-rc-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.rcAct as RCAction;
        this.callbacks.onRcAction(act);
      });
    });
    this.root.querySelector('#mp-rc-takeover')?.addEventListener('click', () => {
      this.callbacks.onRcTakeover();
    });
    this.root.querySelector('#mp-rc-undo')?.addEventListener('click', () => {
      this.callbacks.onRcUndo();
    });
    this.root.querySelector('#mp-rc-reset')?.addEventListener('click', () => {
      this.callbacks.onRcReset();
    });
    this.root.querySelector('#mp-rc-gen')?.addEventListener('click', () => {
      this.callbacks.onRcGenerateCode();
    });

    // Farm & Contracts + Shop
    this.root.querySelectorAll<HTMLButtonElement>('[data-farm-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.farmTab as 'contract' | 'shop';
        this.callbacks.onFarmSubTabChange(tab);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-farm-kind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.farmKind as FarmContractKind;
        this.callbacks.onFarmKindChange(kind);
      });
    });
    this.root.querySelector('#mp-farm-next')?.addEventListener('click', () => {
      this.callbacks.onFarmNextContract();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-buy-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.buyUpgrade as DroneUpgradeId;
        this.callbacks.onFarmBuyUpgrade(id);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-buy-skill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.buySkill as DroneSkillId;
        this.callbacks.onFarmBuySkill(id);
      });
    });
  }

  private esc(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

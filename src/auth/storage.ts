import {
  FarmProfileState,
  GameModeId,
  GhostStep,
  LanguageId,
  LevelProgress,
  ModeProgressRecord,
  UserProfile,
} from '../types';
import { sanitizeFarmState } from '../modes/farmUpgrades';

const STORAGE_USERS_KEY = 'droncode_users_v1';
const STORAGE_SESSION_KEY = 'droncode_session_v1';

interface StoredUserRecord {
  username: string;
  salt: string;
  passwordHash: string;
  profile: UserProfile;
}

export interface ProgressExtra {
  energyUsed?: number;
  ghostTrace?: GhostStep[];
  hardcore?: boolean;
}

export interface LeaderboardEntry {
  username: string;
  stars: 0 | 1 | 2 | 3;
  bestSteps: number | null;
  bestLines: number | null;
  bestEnergy: number | null;
  hardcoreCompleted: boolean;
  badges: ('min-steps' | 'min-lines' | 'min-energy' | 'hardcore')[];
}

/**
 * Pure-JS SHA-256 implementation so password hashing works reliably even when
 * opening the standalone HTML file locally over file:// (where crypto.subtle may be unavailable).
 */
export function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (n: number, b: number) => (n >>> b) | (n << (32 - b));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function generateSalt(): string {
  const arr = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Abstract interface so switching from LocalStorage to a future backend server
 * (POST /api/auth/login, /api/auth/register, /api/profile) requires zero UI changes.
 */
export interface AuthStorageAdapter {
  register(username: string, password: string): { ok: true; profile: UserProfile } | { ok: false; error: string };
  login(username: string, password: string): { ok: true; profile: UserProfile } | { ok: false; error: string };
  logout(): void;
  getCurrentUser(): UserProfile | null;
  saveProgress(
    username: string,
    levelId: string,
    stars: 0 | 1 | 2 | 3,
    steps: number,
    lines: number,
    extra?: ProgressExtra
  ): UserProfile | null;
  saveModeProgress(
    username: string,
    levelId: string,
    mode: GameModeId,
    record: ModeProgressRecord
  ): UserProfile | null;
  saveCodeDraft(username: string, levelId: string, lang: LanguageId, code: string): void;
  setPreferredLanguage(username: string, lang: LanguageId): void;
  saveFarmState(username: string, farmState: FarmProfileState): UserProfile | null;
  getLocalLeaderboard(levelId: string): LeaderboardEntry[];
  exportUserSaveJson(username: string): string | null;
  importUserSaveJson(username: string, json: string): { ok: true; profile: UserProfile } | { ok: false; error: string };
}

class MemoryFallbackStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

function getSafeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const testKey = '__dron_test__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return window.localStorage;
    }
  } catch {
    // Fallback if browser restricts localStorage on file:// or sandboxed iframes
  }
  return new MemoryFallbackStorage();
}

export class LocalAuthStorage implements AuthStorageAdapter {
  private store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

  constructor(customStore?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
    this.store = customStore ?? getSafeStorage();
    this.ensureDemoAccount();
  }

  private readUsers(): Record<string, StoredUserRecord> {
    try {
      const raw = this.store.getItem(STORAGE_USERS_KEY);
      if (!raw) return {};
      return JSON.parse(raw) as Record<string, StoredUserRecord>;
    } catch {
      return {};
    }
  }

  private writeUsers(users: Record<string, StoredUserRecord>): void {
    this.store.setItem(STORAGE_USERS_KEY, JSON.stringify(users));
  }

  private ensureDemoAccount(): void {
    const users = this.readUsers();
    if (!users['pilot']) {
      const salt = 'droncode_demo_salt_v1';
      users['pilot'] = {
        username: 'pilot',
        salt,
        passwordHash: sha256Hex(`${salt}:pilot123`),
        profile: {
          username: 'pilot',
          createdAt: new Date().toISOString(),
          preferredLanguage: 'python',
          progress: {},
          savedCode: {},
        },
      };
      this.writeUsers(users);
    }
  }

  register(username: string, password: string): { ok: true; profile: UserProfile } | { ok: false; error: string } {
    const cleanUser = username.trim();
    if (cleanUser.length < 3 || cleanUser.length > 24) {
      return { ok: false, error: 'Login musi mieć od 3 do 24 znaków.' };
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(cleanUser)) {
      return { ok: false, error: 'Login może zawierać tylko litery, cyfry oraz . _ -' };
    }
    if (password.length < 4) {
      return { ok: false, error: 'Hasło musi mieć minimum 4 znaki.' };
    }

    const key = cleanUser.toLowerCase();
    const users = this.readUsers();
    if (users[key]) {
      return { ok: false, error: 'Taki login jest już zajęty.' };
    }

    const salt = generateSalt();
    const profile: UserProfile = {
      username: cleanUser,
      createdAt: new Date().toISOString(),
      preferredLanguage: 'python',
      progress: {},
      savedCode: {},
    };

    users[key] = {
      username: cleanUser,
      salt,
      passwordHash: sha256Hex(`${salt}:${password}`),
      profile,
    };

    this.writeUsers(users);
    this.store.setItem(STORAGE_SESSION_KEY, key);
    return { ok: true, profile };
  }

  login(username: string, password: string): { ok: true; profile: UserProfile } | { ok: false; error: string } {
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      return { ok: false, error: 'Podaj login i hasło.' };
    }

    const key = cleanUser.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) {
      return { ok: false, error: 'Nieprawidłowy login lub hasło.' };
    }

    const expected = sha256Hex(`${rec.salt}:${password}`);
    if (expected !== rec.passwordHash) {
      return { ok: false, error: 'Nieprawidłowy login lub hasło.' };
    }

    this.store.setItem(STORAGE_SESSION_KEY, key);
    return { ok: true, profile: rec.profile };
  }

  logout(): void {
    this.store.removeItem(STORAGE_SESSION_KEY);
  }

  getCurrentUser(): UserProfile | null {
    const key = this.store.getItem(STORAGE_SESSION_KEY);
    if (!key) return null;
    const users = this.readUsers();
    return users[key]?.profile ?? null;
  }

  saveProgress(
    username: string,
    levelId: string,
    stars: 0 | 1 | 2 | 3,
    steps: number,
    lines: number,
    extra: ProgressExtra = {}
  ): UserProfile | null {
    const key = username.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) return null;

    const prev: LevelProgress = rec.profile.progress[levelId] ?? {
      completed: false,
      hardcoreCompleted: false,
      stars: 0,
      bestSteps: null,
      bestLines: null,
      bestEnergy: null,
    };

    const energy = extra.energyUsed ?? steps;
    const improvedSteps = prev.bestSteps === null || steps <= prev.bestSteps;
    const nextGhost =
      extra.ghostTrace && extra.ghostTrace.length > 0 && (improvedSteps || !prev.bestGhost)
        ? extra.ghostTrace
        : prev.bestGhost;

    rec.profile.progress[levelId] = {
      completed: prev.completed || stars > 0,
      hardcoreCompleted: Boolean(prev.hardcoreCompleted || (extra.hardcore && stars > 0)),
      stars: Math.max(prev.stars, stars) as 0 | 1 | 2 | 3,
      bestSteps: prev.bestSteps === null ? steps : Math.min(prev.bestSteps, steps),
      bestLines: prev.bestLines === null ? lines : Math.min(prev.bestLines, lines),
      bestEnergy: prev.bestEnergy === null || prev.bestEnergy === undefined ? energy : Math.min(prev.bestEnergy, energy),
      bestGhost: nextGhost,
      modeRecords: prev.modeRecords,
    };

    this.writeUsers(users);
    return rec.profile;
  }

  saveModeProgress(
    username: string,
    levelId: string,
    mode: GameModeId,
    record: ModeProgressRecord
  ): UserProfile | null {
    const key = username.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) return null;

    const prev: LevelProgress = rec.profile.progress[levelId] ?? {
      completed: false,
      hardcoreCompleted: false,
      stars: 0,
      bestSteps: null,
      bestLines: null,
      bestEnergy: null,
    };

    const prevMode = prev.modeRecords?.[mode];
    const improvedScore =
      record.bestScore !== undefined &&
      (prevMode?.bestScore === undefined || record.bestScore >= prevMode.bestScore);
    const improvedSteps =
      record.bestSteps !== undefined &&
      (prevMode?.bestSteps === undefined || record.bestSteps <= prevMode.bestSteps);

    const mergedMode: ModeProgressRecord = {
      completed: Boolean(prevMode?.completed || record.completed),
      bestScore:
        record.bestScore !== undefined
          ? prevMode?.bestScore === undefined
            ? record.bestScore
            : Math.max(prevMode.bestScore, record.bestScore)
          : prevMode?.bestScore,
      bestSteps:
        record.bestSteps !== undefined
          ? prevMode?.bestSteps === undefined
            ? record.bestSteps
            : Math.min(prevMode.bestSteps, record.bestSteps)
          : prevMode?.bestSteps,
      bestEnergy:
        record.bestEnergy !== undefined
          ? prevMode?.bestEnergy === undefined
            ? record.bestEnergy
            : Math.min(prevMode.bestEnergy, record.bestEnergy)
          : prevMode?.bestEnergy,
      bestGhost:
        record.bestGhost && record.bestGhost.length > 0 && (improvedScore || improvedSteps || !prevMode?.bestGhost)
          ? record.bestGhost
          : prevMode?.bestGhost,
      passedSummary: record.passedSummary ?? prevMode?.passedSummary,
      updatedAt: new Date().toISOString(),
    };

    rec.profile.progress[levelId] = {
      ...prev,
      modeRecords: {
        ...(prev.modeRecords ?? {}),
        [mode]: mergedMode,
      },
    };

    this.writeUsers(users);
    return rec.profile;
  }

  saveCodeDraft(username: string, levelId: string, lang: LanguageId, code: string): void {
    const key = username.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) return;

    if (!rec.profile.savedCode[levelId]) {
      rec.profile.savedCode[levelId] = {};
    }
    rec.profile.savedCode[levelId][lang] = code;
    this.writeUsers(users);
  }

  setPreferredLanguage(username: string, lang: LanguageId): void {
    const key = username.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) return;

    rec.profile.preferredLanguage = lang;
    this.writeUsers(users);
  }

  saveFarmState(username: string, farmState: FarmProfileState): UserProfile | null {
    const key = username.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) return null;

    rec.profile.farmState = sanitizeFarmState(farmState);
    this.writeUsers(users);
    return rec.profile;
  }

  getLocalLeaderboard(levelId: string): LeaderboardEntry[] {
    const users = this.readUsers();
    const entries: LeaderboardEntry[] = [];

    for (const rec of Object.values(users)) {
      const p = rec.profile.progress[levelId];
      if (!p || !p.completed) continue;
      entries.push({
        username: rec.profile.username,
        stars: p.stars,
        bestSteps: p.bestSteps,
        bestLines: p.bestLines,
        bestEnergy: p.bestEnergy ?? p.bestSteps,
        hardcoreCompleted: Boolean(p.hardcoreCompleted),
        badges: [],
      });
    }

    if (entries.length === 0) return [];

    const minSteps = Math.min(...entries.map((e) => e.bestSteps ?? Infinity));
    const minLines = Math.min(...entries.map((e) => e.bestLines ?? Infinity));
    const minEnergy = Math.min(...entries.map((e) => e.bestEnergy ?? Infinity));

    for (const e of entries) {
      if (e.bestSteps !== null && e.bestSteps === minSteps) e.badges.push('min-steps');
      if (e.bestLines !== null && e.bestLines === minLines) e.badges.push('min-lines');
      if (e.bestEnergy !== null && e.bestEnergy === minEnergy) e.badges.push('min-energy');
      if (e.hardcoreCompleted) e.badges.push('hardcore');
    }

    entries.sort((a, b) => {
      if (b.stars !== a.stars) return b.stars - a.stars;
      const sa = a.bestSteps ?? 9999;
      const sb = b.bestSteps ?? 9999;
      if (sa !== sb) return sa - sb;
      return (a.bestLines ?? 9999) - (b.bestLines ?? 9999);
    });

    return entries;
  }

  exportUserSaveJson(username: string): string | null {
    const key = username.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) return null;
    return JSON.stringify(
      {
        format: 'dronlab-save-v2',
        exportedAt: new Date().toISOString(),
        username: rec.profile.username,
        preferredLanguage: rec.profile.preferredLanguage,
        progress: rec.profile.progress,
        savedCode: rec.profile.savedCode,
        farmState: rec.profile.farmState ? sanitizeFarmState(rec.profile.farmState) : undefined,
      },
      null,
      2
    );
  }

  importUserSaveJson(
    username: string,
    json: string
  ): { ok: true; profile: UserProfile } | { ok: false; error: string } {
    const key = username.toLowerCase();
    const users = this.readUsers();
    const rec = users[key];
    if (!rec) return { ok: false, error: 'Nie znaleziono aktywnego profilu.' };

    try {
      const parsed = JSON.parse(json) as {
        format?: string;
        preferredLanguage?: LanguageId;
        progress?: Record<string, LevelProgress>;
        savedCode?: Record<string, Partial<Record<LanguageId, string>>>;
        farmState?: Partial<FarmProfileState>;
      };
      if (!parsed || typeof parsed !== 'object' || (!parsed.progress && !parsed.savedCode && !parsed.farmState)) {
        return { ok: false, error: 'Plik zapisu nie zawiera danych postępu DronLab.' };
      }

      // Merge progress keeping highest stars / lowest steps / lines / energy + per-mode records
      if (parsed.progress && typeof parsed.progress === 'object') {
        for (const [lvlId, incoming] of Object.entries(parsed.progress)) {
          if (!incoming || typeof incoming !== 'object') continue;
          const prev = rec.profile.progress[lvlId];
          const mergedModes: LevelProgress['modeRecords'] = {
            ...(prev?.modeRecords ?? {}),
          };
          if (incoming.modeRecords && typeof incoming.modeRecords === 'object') {
            for (const [mKey, mRec] of Object.entries(incoming.modeRecords)) {
              if (!mRec || typeof mRec !== 'object') continue;
              const modeId = mKey as GameModeId;
              const existingM = mergedModes[modeId];
              mergedModes[modeId] = {
                completed: Boolean(existingM?.completed || mRec.completed),
                bestScore:
                  typeof mRec.bestScore === 'number'
                    ? existingM?.bestScore === undefined
                      ? mRec.bestScore
                      : Math.max(existingM.bestScore, mRec.bestScore)
                    : existingM?.bestScore,
                bestSteps:
                  typeof mRec.bestSteps === 'number'
                    ? existingM?.bestSteps === undefined
                      ? mRec.bestSteps
                      : Math.min(existingM.bestSteps, mRec.bestSteps)
                    : existingM?.bestSteps,
                bestEnergy:
                  typeof mRec.bestEnergy === 'number'
                    ? existingM?.bestEnergy === undefined
                      ? mRec.bestEnergy
                      : Math.min(existingM.bestEnergy, mRec.bestEnergy)
                    : existingM?.bestEnergy,
                bestGhost: existingM?.bestGhost ?? (Array.isArray(mRec.bestGhost) ? mRec.bestGhost : undefined),
                passedSummary: mRec.passedSummary ?? existingM?.passedSummary,
                updatedAt: mRec.updatedAt ?? existingM?.updatedAt,
              };
            }
          }
          const finalModes = Object.keys(mergedModes).length > 0 ? mergedModes : undefined;

          if (!prev) {
            rec.profile.progress[lvlId] = {
              completed: Boolean(incoming.completed),
              hardcoreCompleted: Boolean(incoming.hardcoreCompleted),
              stars: (Math.max(0, Math.min(3, Number(incoming.stars) || 0)) as 0 | 1 | 2 | 3),
              bestSteps: typeof incoming.bestSteps === 'number' ? incoming.bestSteps : null,
              bestLines: typeof incoming.bestLines === 'number' ? incoming.bestLines : null,
              bestEnergy: typeof incoming.bestEnergy === 'number' ? incoming.bestEnergy : null,
              bestGhost: Array.isArray(incoming.bestGhost) ? incoming.bestGhost : undefined,
              modeRecords: finalModes,
            };
          } else {
            rec.profile.progress[lvlId] = {
              completed: prev.completed || Boolean(incoming.completed),
              hardcoreCompleted: Boolean(prev.hardcoreCompleted || incoming.hardcoreCompleted),
              stars: Math.max(prev.stars, Number(incoming.stars) || 0) as 0 | 1 | 2 | 3,
              bestSteps:
                typeof incoming.bestSteps === 'number'
                  ? prev.bestSteps === null
                    ? incoming.bestSteps
                    : Math.min(prev.bestSteps, incoming.bestSteps)
                  : prev.bestSteps,
              bestLines:
                typeof incoming.bestLines === 'number'
                  ? prev.bestLines === null
                    ? incoming.bestLines
                    : Math.min(prev.bestLines, incoming.bestLines)
                  : prev.bestLines,
              bestEnergy:
                typeof incoming.bestEnergy === 'number'
                  ? prev.bestEnergy === null || prev.bestEnergy === undefined
                    ? incoming.bestEnergy
                    : Math.min(prev.bestEnergy, incoming.bestEnergy)
                  : prev.bestEnergy,
              bestGhost: prev.bestGhost ?? (Array.isArray(incoming.bestGhost) ? incoming.bestGhost : undefined),
              modeRecords: finalModes,
            };
          }
        }
      }

      if (parsed.savedCode && typeof parsed.savedCode === 'object') {
        for (const [lvlId, langs] of Object.entries(parsed.savedCode)) {
          if (!langs || typeof langs !== 'object') continue;
          rec.profile.savedCode[lvlId] = {
            ...(rec.profile.savedCode[lvlId] ?? {}),
            ...langs,
          };
        }
      }

      if (parsed.farmState && typeof parsed.farmState === 'object') {
        const curFarm = sanitizeFarmState(rec.profile.farmState);
        const incFarm = sanitizeFarmState(parsed.farmState);
        rec.profile.farmState = sanitizeFarmState({
          credits: Math.max(curFarm.credits, incFarm.credits),
          totalEarned: Math.max(curFarm.totalEarned, incFarm.totalEarned),
          contractsCompleted: Math.max(curFarm.contractsCompleted, incFarm.contractsCompleted),
          harvestTier: Math.max(curFarm.harvestTier, incFarm.harvestTier),
          courierTier: Math.max(curFarm.courierTier, incFarm.courierTier),
          upgrades: {
            battery_pack: Math.max(curFarm.upgrades.battery_pack, incFarm.upgrades.battery_pack),
            eco_motors: Math.max(curFarm.upgrades.eco_motors, incFarm.upgrades.eco_motors),
            cargo_bay: Math.max(curFarm.upgrades.cargo_bay, incFarm.upgrades.cargo_bay),
            yield_boost: Math.max(curFarm.upgrades.yield_boost, incFarm.upgrades.yield_boost),
          },
          skills: Array.from(new Set([...curFarm.skills, ...incFarm.skills])),
        });
      }

      if (parsed.preferredLanguage) {
        rec.profile.preferredLanguage = parsed.preferredLanguage;
      }

      this.writeUsers(users);
      return { ok: true, profile: rec.profile };
    } catch {
      return { ok: false, error: 'Niepoprawny plik JSON zapisu postępów.' };
    }
  }
}

export const authStorage: AuthStorageAdapter = new LocalAuthStorage();

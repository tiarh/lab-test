import {
  configurationKey, createLab, getStatus,
  type LabState, type ProbeId, type ScenarioId, type Vendor,
} from './engine';
import { findScenario, isVendor } from './catalog';

export type Evidence = {
  id: ProbeId;
  origin: 'router' | 'a' | 'b';
  revision: number;
  ok: boolean;
  detail: string;
};

export type Checkpoint = {
  id: string;
  revision: number;
  state: LabState;
  label: string;
  appliedKey: string;
};

export type Attempt = {
  version: 1;
  key: string;
  vendor: Vendor;
  scenario: ScenarioId;
  state: LabState;
  routerLog: string[];
  clientLog: string[];
  commands: string[];
  revision: number;
  evidence: Evidence[];
  notes: string;
  completed: boolean;
  checkpoints?: Checkpoint[];
};

const database = 'lab-noc';
const store = 'attempts';
const activeKey = 'current';
const checkpointLimit = 10;

export function makeAttempt(vendor: Vendor, scenario: ScenarioId): Attempt {
  return {
    version: 1, key: crypto.randomUUID(), vendor, scenario, state: createLab(vendor, scenario),
    routerLog: ['Konsol router siap. Ketik perintah CLI di bawah.'],
    clientLog: ['Konsol PC A. Gunakan ipconfig, ping, atau nslookup.'],
    commands: [], revision: 0, evidence: [], notes: '', completed: false, checkpoints: [],
  };
}

export function configurationChanged(previous: LabState, current: LabState) {
  return configurationKey(previous) !== configurationKey(current);
}

export function commitGuiChange(attempt: Attempt, nextState: LabState, label: string): Attempt {
  if (configurationKey(attempt.state) === configurationKey(nextState)) {
    return attempt;
  }
  const checkpoint: Checkpoint = {
    id: crypto.randomUUID(),
    revision: attempt.revision,
    state: structuredClone(attempt.state),
    label,
    appliedKey: configurationKey(nextState),
  };
  return {
    ...attempt,
    state: nextState,
    revision: attempt.revision + 1,
    completed: attempt.completed ? false : attempt.completed,
    checkpoints: [...(attempt.checkpoints ?? []), checkpoint].slice(-checkpointLimit),
  };
}

export type UndoGuiResult =
  | { ok: true; attempt: Attempt }
  | { ok: false; attempt: Attempt; reason: string };

export function undoGuiChange(attempt: Attempt): UndoGuiResult {
  const checkpoints = attempt.checkpoints ?? [];
  const checkpoint = checkpoints.at(-1);
  if (!checkpoint) {
    return { ok: false, attempt, reason: 'Tidak ada perubahan GUI yang bisa dibatalkan.' };
  }
  if (configurationKey(attempt.state) !== checkpoint.appliedKey) {
    return {
      ok: false,
      attempt,
      reason: 'Konfigurasi berubah lewat CLI setelah perubahan ini. Batalkan lewat CLI atau muat ulang sesi.',
    };
  }
  return {
    ok: true,
    attempt: {
      ...attempt,
      state: structuredClone(checkpoint.state),
      revision: attempt.revision + 1,
      completed: false,
      checkpoints: checkpoints.slice(0, -1),
    },
  };
}

function sanitizeCheckpoints(value: unknown, vendor: Vendor, scenario: ScenarioId): Checkpoint[] {
  if (!Array.isArray(value)) return [];
  const checkpoints: Checkpoint[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const checkpoint = entry as Partial<Checkpoint>;
    if (typeof checkpoint.id !== 'string' || typeof checkpoint.label !== 'string'
        || typeof checkpoint.appliedKey !== 'string'
        || typeof checkpoint.revision !== 'number' || !Number.isInteger(checkpoint.revision)
        || !checkpoint.state || typeof checkpoint.state !== 'object') continue;
    if (checkpoint.state.vendor !== vendor || checkpoint.state.scenario !== scenario) continue;
    try {
      getStatus(checkpoint.state);
    } catch {
      continue;
    }
    checkpoints.push({
      id: checkpoint.id,
      revision: checkpoint.revision,
      state: checkpoint.state,
      label: checkpoint.label,
      appliedKey: checkpoint.appliedKey,
    });
  }
  return checkpoints.slice(-checkpointLimit);
}

export function normalizeAttempt(value: unknown): Attempt | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<Attempt>;
  if (candidate.version !== 1 || !isVendor(candidate.vendor) || !findScenario(candidate.scenario)) return undefined;
  if (typeof candidate.key !== 'string' || typeof candidate.notes !== 'string'
      || typeof candidate.revision !== 'number' || !Number.isInteger(candidate.revision)
      || typeof candidate.completed !== 'boolean' || !Array.isArray(candidate.evidence)
      || !Array.isArray(candidate.routerLog) || !Array.isArray(candidate.clientLog)
      || !Array.isArray(candidate.commands)
      || !candidate.state || typeof candidate.state !== 'object') return undefined;
  if (candidate.state.vendor !== candidate.vendor || candidate.state.scenario !== candidate.scenario) return undefined;
  try {
    getStatus(candidate.state);
  } catch {
    return undefined;
  }
  return {
    ...candidate,
    version: 1,
    key: candidate.key,
    vendor: candidate.vendor,
    scenario: candidate.scenario as ScenarioId,
    state: candidate.state,
    routerLog: candidate.routerLog,
    clientLog: candidate.clientLog,
    commands: candidate.commands,
    revision: candidate.revision,
    evidence: candidate.evidence,
    notes: candidate.notes,
    completed: candidate.completed,
    checkpoints: sanitizeCheckpoints(candidate.checkpoints, candidate.vendor, candidate.scenario as ScenarioId),
  };
}

let connection: Promise<IDBDatabase> | undefined;

function openDatabase() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Penyimpanan diblokir oleh tab lain.'));
  });
  return connection;
}

export async function loadAttempt() {
  const db = await openDatabase();
  const value = await new Promise<unknown>((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(activeKey);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return normalizeAttempt(value);
}

export async function saveAttempt(attempt: Attempt) {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(store, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
    transaction.objectStore(store).put(attempt, activeKey);
  });
}

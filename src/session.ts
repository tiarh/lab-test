import {
  configurationKey, createLab, getStatus, probeOutput,
  type LabState, type ProbeId, type ProbeResult, type ScenarioId, type Vendor,
} from './engine';
import { findScenario, isVendor, probes } from './catalog';
import { migrateLegacyDiagnosticLine } from './engine/legacy-diagnostics';

export type Evidence = {
  id: ProbeId;
  origin: 'router' | 'a' | 'b';
  revision: number;
} & ProbeResult;

export type Checkpoint = {
  id: string;
  revision: number;
  state: LabState;
  label: string;
  appliedKey: string;
};

export type Attempt = {
  version: 2;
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
  unnecessaryChanges?: string[];
};

const database = 'lab-noc';
const store = 'attempts';
const legacyKey = 'current';
const activeKey = 'current-v2';
const checkpointLimit = 10;
const trainingModeKey = 'lab-noc-training-mode';

export type TrainingMode = 'noc' | 'learning';

export function loadTrainingMode(): TrainingMode {
  try {
    return localStorage.getItem(trainingModeKey) === 'learning' ? 'learning' : 'noc';
  } catch {
    return 'noc';
  }
}

export function saveTrainingMode(mode: TrainingMode) {
  try {
    localStorage.setItem(trainingModeKey, mode);
  } catch {
    // The selected mode still applies to the current page.
  }
}

export function makeAttempt(vendor: Vendor, scenario: ScenarioId): Attempt {
  return {
    version: 2, key: crypto.randomUUID(), vendor, scenario, state: createLab(vendor, scenario),
    routerLog: ['Konsol router siap. Ketik perintah CLI di bawah.'],
    clientLog: ['Konsol PC A. Gunakan ipconfig, ping, atau nslookup.'],
    commands: [], revision: 0, evidence: [], notes: '', completed: false, checkpoints: [],
  };
}

export function configurationChanged(previous: LabState, current: LabState) {
  return configurationKey(previous) !== configurationKey(current);
}

export function recordUnnecessaryChange(attempt: Attempt, label: string): Attempt {
  if (attempt.scenario !== 'upstream') return attempt;
  return { ...attempt, unnecessaryChanges: [...(attempt.unnecessaryChanges ?? []), label].slice(-200) };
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
  return recordUnnecessaryChange({
    ...attempt,
    state: nextState,
    revision: attempt.revision + 1,
    completed: attempt.completed ? false : attempt.completed,
    checkpoints: [...(attempt.checkpoints ?? []), checkpoint].slice(-checkpointLimit),
  }, label);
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

function normalizeEvidence(entries: unknown[], legacy: boolean): Evidence[] {
  return entries.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const item = entry as Partial<Evidence> & { ok?: boolean };
    const id = probes.find((probe) => probe.id === item.id)?.id;
    const { origin, revision } = item;
    if (!id || (origin !== 'router' && origin !== 'a' && origin !== 'b')
        || typeof revision !== 'number' || !Number.isInteger(revision)) return [];
    if (legacy) {
      if (typeof item.ok !== 'boolean') return [];
      const status = item.ok ? 'passed' : 'failed';
      return [{ id, origin, revision, status, rawOutput: probeOutput(id, status) }];
    }
    if ((item.status !== 'passed' && item.status !== 'failed') || typeof item.rawOutput !== 'string') return [];
    return [{ id, origin, revision, status: item.status, rawOutput: item.rawOutput }];
  });
}

function normalizeLog(lines: unknown[], legacy: boolean): string[] {
  const strings = lines.filter((line): line is string => typeof line === 'string');
  return legacy ? strings.map(migrateLegacyDiagnosticLine) : strings;
}

export function normalizeAttempt(value: unknown): Attempt | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Omit<Partial<Attempt>, 'version' | 'evidence'> & { version?: number; evidence?: unknown };
  if ((candidate.version !== 1 && candidate.version !== 2) || !isVendor(candidate.vendor) || !findScenario(candidate.scenario)) return undefined;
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
  const legacy = candidate.version === 1;
  return {
    version: 2,
    key: candidate.key,
    vendor: candidate.vendor,
    scenario: candidate.scenario as ScenarioId,
    state: candidate.state,
    routerLog: normalizeLog(candidate.routerLog, legacy),
    clientLog: normalizeLog(candidate.clientLog, legacy),
    commands: normalizeLog(candidate.commands, legacy),
    revision: candidate.revision,
    evidence: normalizeEvidence(candidate.evidence, legacy),
    notes: candidate.notes,
    completed: candidate.completed,
    checkpoints: sanitizeCheckpoints(candidate.checkpoints, candidate.vendor, candidate.scenario as ScenarioId),
    ...(Array.isArray(candidate.unnecessaryChanges) && {
      unnecessaryChanges: candidate.unnecessaryChanges.filter((label): label is string => typeof label === 'string').slice(-200),
    }),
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
  return new Promise<Attempt | undefined>((resolve, reject) => {
    const transaction = db.transaction(store, 'readwrite');
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
    const attempts = transaction.objectStore(store);
    let attempt: Attempt | undefined;
    transaction.oncomplete = () => resolve(attempt);
    const current = attempts.get(activeKey);
    current.onsuccess = () => {
      if (current.result !== undefined) {
        attempt = normalizeAttempt(current.result);
        return;
      }
      const previous = attempts.get(legacyKey);
      previous.onsuccess = () => {
        attempt = normalizeAttempt(previous.result);
        if (attempt) attempts.put(attempt, activeKey);
      };
    };
  });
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

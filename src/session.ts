import { createLab, getStatus, type LabState, type ProbeId, type ScenarioId, type Vendor } from './engine';
import { findScenario, isVendor } from './catalog';

export type Evidence = {
  id: ProbeId;
  origin: 'router' | 'a' | 'b';
  revision: number;
  ok: boolean;
  detail: string;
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
};

const database = 'lab-noc';
const store = 'attempts';
const activeKey = 'current';

export function makeAttempt(vendor: Vendor, scenario: ScenarioId): Attempt {
  return {
    version: 1, key: crypto.randomUUID(), vendor, scenario, state: createLab(vendor, scenario),
    routerLog: ['Konsol router siap. Ketik perintah CLI di bawah.'],
    clientLog: ['Konsol PC A. Gunakan ipconfig, ping, atau nslookup.'],
    commands: [], revision: 0, evidence: [], notes: '', completed: false,
  };
}

export function configurationChanged(previous: LabState, current: LabState) {
  const networkConfiguration = ({ ports, routes, nat, acl, clientDns }: LabState) =>
    JSON.stringify({ ports, routes, nat, acl, clientDns });
  return networkConfiguration(previous) !== networkConfiguration(current);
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
  const value = await new Promise<Attempt | undefined>((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(activeKey);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (!value || value.version !== 1 || !isVendor(value.vendor) || !findScenario(value.scenario)
      || typeof value.key !== 'string' || typeof value.notes !== 'string' || !Number.isInteger(value.revision)
      || typeof value.completed !== 'boolean' || !Array.isArray(value.evidence)
      || !Array.isArray(value.routerLog) || !Array.isArray(value.clientLog)
      || !Array.isArray(value.commands)) return undefined;
  try {
    if (value.state.vendor !== value.vendor || value.state.scenario !== value.scenario) return undefined;
    getStatus(value.state);
    return value;
  } catch {
    return undefined;
  }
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

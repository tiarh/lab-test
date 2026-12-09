import {
  type Cidr, type LabState, type NatRule, type PortId, type Vendor,
  DIAGNOSIS_ONLY, PORTS, formatCidr, network, parseCidr,
} from './model'

export type NatChange =
  | { action: 'add'; port: PortId; source: string | null }
  | { action: 'set'; index: number; port?: PortId; source?: string | null }
  | { action: 'remove'; index: number }

export type NatChangeCode = 'read-only' | 'unsupported' | 'invalid' | 'failed'

export interface NatPreview {
  valid: boolean
  errors: string[]
  change?: NatChange
  before: NatRule[]
  after: NatRule[]
}

export interface NatChangeResult {
  accepted: boolean
  state: LabState
  lines: string[]
  changed: boolean
  code?: NatChangeCode
  detail?: string
}

const INVALID_SOURCE = 'Sumber NAT harus berupa prefix IPv4 yang valid, misalnya 192.168.10.0/24.'
const INVALID_PORT = 'Antarmuka keluar harus wan atau lan.'
const INVALID_INDEX = 'Indeks aturan NAT tidak valid.'
const UNKNOWN_CHANGE = 'Perubahan NAT tidak dikenal.'
const FAILED = 'Perubahan NAT gagal diterapkan. Konfigurasi tidak berubah.'
const UNSUPPORTED = 'Konfigurasi NAT terstruktur baru tersedia untuk RouterOS. Gunakan CLI untuk profil ini.'

export function isReadOnlyIncident(state: LabState): boolean {
  return state.scenario === 'upstream'
}

export function natCapability(vendor: Vendor): boolean {
  return vendor === 'mikrotik'
}

type ParsedSource = { ok: true; cidr: Cidr | null } | { ok: false }

function parseSource(value: string | null): ParsedSource {
  if (value === null) {
    return { ok: true, cidr: null }
  }
  if (typeof value !== 'string') {
    return { ok: false }
  }
  const parsed = parseCidr(value)
  return parsed ? { ok: true, cidr: network(parsed) } : { ok: false }
}

function validPort(value: unknown): value is PortId {
  return typeof value === 'string' && PORTS.includes(value as PortId)
}

function validIndex(value: unknown, length: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length
}

type Evaluation =
  | { ok: true; change: NatChange; before: NatRule[]; after: NatRule[] }
  | { ok: false; code: NatChangeCode; detail: string; before: NatRule[] }

function invalid(detail: string, before: NatRule[]): Evaluation {
  return { ok: false, code: 'invalid', detail, before }
}

function evaluateNatChange(state: LabState, change: NatChange): Evaluation {
  const before = state.nat
  if (isReadOnlyIncident(state)) {
    return { ok: false, code: 'read-only', detail: DIAGNOSIS_ONLY, before }
  }
  if (!natCapability(state.vendor)) {
    return { ok: false, code: 'unsupported', detail: UNSUPPORTED, before }
  }
  if (!change || typeof change !== 'object') {
    return invalid(UNKNOWN_CHANGE, before)
  }
  switch (change.action) {
    case 'add': {
      if (!validPort(change.port)) {
        return invalid(INVALID_PORT, before)
      }
      const source = parseSource(change.source)
      if (!source.ok) {
        return invalid(INVALID_SOURCE, before)
      }
      const after = structuredClone(before)
      after.push({ port: change.port, source: source.cidr, acl: null })
      return {
        ok: true,
        change: { action: 'add', port: change.port, source: source.cidr ? formatCidr(source.cidr) : null },
        before,
        after,
      }
    }
    case 'set': {
      if (!validIndex(change.index, before.length)) {
        return invalid(INVALID_INDEX, before)
      }
      const existing = before[change.index]
      let port = existing.port
      if (change.port !== undefined) {
        if (!validPort(change.port)) {
          return invalid(INVALID_PORT, before)
        }
        port = change.port
      }
      let source: Cidr | null = existing.source ? { ...existing.source } : null
      if (change.source !== undefined) {
        const parsed = parseSource(change.source)
        if (!parsed.ok) {
          return invalid(INVALID_SOURCE, before)
        }
        source = parsed.cidr
      }
      const after = structuredClone(before)
      after[change.index] = { port, source, acl: existing.acl }
      return {
        ok: true,
        change: { action: 'set', index: change.index, port, source: source ? formatCidr(source) : null },
        before,
        after,
      }
    }
    case 'remove': {
      if (!validIndex(change.index, before.length)) {
        return invalid(INVALID_INDEX, before)
      }
      const after = structuredClone(before)
      after.splice(change.index, 1)
      return { ok: true, change: { action: 'remove', index: change.index }, before, after }
    }
    default:
      return invalid(UNKNOWN_CHANGE, before)
  }
}

export function previewNatChange(state: LabState, change: NatChange): NatPreview {
  const evaluation = evaluateNatChange(state, change)
  if (!evaluation.ok) {
    return {
      valid: false,
      errors: [evaluation.detail],
      before: [...evaluation.before],
      after: [...evaluation.before],
    }
  }
  return {
    valid: true,
    errors: [],
    change: evaluation.change,
    before: [...evaluation.before],
    after: evaluation.after,
  }
}

export function applyNatChange(state: LabState, change: NatChange): NatChangeResult {
  try {
    const evaluation = evaluateNatChange(state, change)
    if (!evaluation.ok) {
      return {
        accepted: false,
        state,
        lines: [evaluation.detail],
        changed: false,
        code: evaluation.code,
        detail: evaluation.detail,
      }
    }
    const changed = JSON.stringify(evaluation.before) !== JSON.stringify(evaluation.after)
    return {
      accepted: true,
      state: changed ? { ...state, nat: evaluation.after } : state,
      lines: [],
      changed,
    }
  } catch {
    return {
      accepted: false,
      state,
      lines: [FAILED],
      changed: false,
      code: 'failed',
      detail: FAILED,
    }
  }
}

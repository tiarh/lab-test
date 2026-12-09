import { command, type CommandResult } from './configuration'
import { ciscoPrompt, runCisco } from './cisco'
import { executeClientCommand } from './diagnostics'
import { huaweiPrompt, runHuawei } from './huawei'
import { mikrotikPrompt, runMikrotik } from './mikrotik'
import { type LabState, DIAGNOSIS_ONLY, configurationKey } from './model'

export {
  applyNatChange, isReadOnlyIncident, natCapability, previewNatChange,
} from './changes'
export type {
  NatChange, NatChangeCode, NatChangeResult, NatPreview,
} from './changes'
export {
  DIAGNOSIS_ONLY, LAB_ADDRESSES, PORTS, VENDOR_PORTS, configurationKey, createLab, formatCidr, getStatus, grade, probe, probeOutput,
} from './model'
export type { ClientId, GradeOptions, LabState, PortId, ProbeId, ProbeResult, ProbeStatus, ScenarioId, Vendor } from './model'
export { revealDiagnosis } from './assessment'
export { migrateLegacyDiagnosticLine } from './legacy-diagnostics'
export { executeClientCommand } from './diagnostics'

const adapters = {
  mikrotik: { prompt: mikrotikPrompt, run: runMikrotik },
  cisco: { prompt: ciscoPrompt, run: runCisco },
  huawei: { prompt: huaweiPrompt, run: runHuawei },
}

export function getPrompt(state: LabState): string {
  return adapters[state.vendor].prompt(state)
}

export function executeCommand(state: LabState, input: string): CommandResult {
  if (input.length > 500) {
    return { state, lines: ['Perintah terlalu panjang untuk terminal lab.'] }
  }
  if (/[\r\n]/.test(input.trim())) {
    return { state, lines: ['Masukkan satu perintah per baris.'] }
  }
  const parsed = command(input)
  if (!parsed.words.length) return { state, lines: [] }
  if (parsed.lower[0] === 'client') {
    const selector = parsed.lower[1]
    const explicit = selector === 'a' || selector === 'b'
    return executeClientCommand(state, parsed.words.slice(explicit ? 2 : 1).join(' '), explicit ? selector : 'a')
  }
  const candidate = structuredClone(state)
  const lines = adapters[state.vendor].run(candidate, parsed)
  if (state.scenario === 'upstream' && configurationKey(candidate) !== configurationKey(state)) {
    return { state, lines: [DIAGNOSIS_ONLY] }
  }
  return { state: JSON.stringify(candidate) === JSON.stringify(state) ? state : candidate, lines }
}

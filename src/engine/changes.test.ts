import { describe, expect, it } from 'vitest'
import {
  applyNatChange,
  configurationKey,
  createLab,
  executeCommand,
  natCapability,
  previewNatChange,
} from './index'

describe('typed NAT changes', () => {
  it('adds a canonical source rule without mutating the input state', () => {
    const seed = createLab('mikrotik', 'nat')
    const original = structuredClone(seed)
    const result = applyNatChange(seed, { action: 'add', port: 'wan', source: '192.168.10.5/24' })
    expect(result.accepted).toBe(true)
    expect(result.changed).toBe(true)
    expect(result.state.nat).toHaveLength(seed.nat.length + 1)
    expect(result.state.nat.at(-1)).toEqual({ port: 'wan', source: { ip: '192.168.10.0', prefix: 24 }, acl: null })
    expect(seed).toEqual(original)
  })

  it('edits port and source independently, keeping existing values when omitted', () => {
    const seed = createLab('mikrotik', 'nat')
    const edited = applyNatChange(seed, { action: 'set', index: 0, source: '192.168.10.0/24' })
    expect(edited.state.nat[0]).toEqual({ port: 'wan', source: { ip: '192.168.10.0', prefix: 24 }, acl: null })
    const moved = applyNatChange(edited.state, { action: 'set', index: 0, port: 'lan' })
    expect(moved.state.nat[0]).toEqual({ port: 'lan', source: { ip: '192.168.10.0', prefix: 24 }, acl: null })
    const any = applyNatChange(moved.state, { action: 'set', index: 0, source: null })
    expect(any.state.nat[0].source).toBeNull()
  })

  it('removes a rule by index', () => {
    const seed = createLab('mikrotik', 'nat')
    const result = applyNatChange(seed, { action: 'remove', index: 0 })
    expect(result.accepted).toBe(true)
    expect(result.changed).toBe(true)
    expect(result.state.nat).toEqual([])
  })

  it('rejects malformed or out-of-range sources', () => {
    const seed = createLab('mikrotik', 'nat')
    for (const source of ['192.168.10.0/33', 'bukan-cidr', '192.168.10.0', '']) {
      const result = applyNatChange(seed, { action: 'add', port: 'wan', source })
      expect(result.accepted).toBe(false)
      expect(result.code).toBe('invalid')
      expect(result.state).toBe(seed)
      expect(result.detail).not.toContain('192.168.10.0/24')
    }
  })

  it('rejects invalid indexes and interfaces', () => {
    const seed = createLab('mikrotik', 'nat')
    for (const index of [-1, 1, 1.5]) {
      const remove = applyNatChange(seed, { action: 'remove', index })
      expect(remove.accepted).toBe(false)
      expect(remove.code).toBe('invalid')
      expect(remove.state).toBe(seed)
    }
    const set = applyNatChange(seed, { action: 'set', index: 5, source: null })
    expect(set.accepted).toBe(false)
    expect(set.state).toBe(seed)
    const port = applyNatChange(seed, { action: 'add', port: 'ether1' as never, source: null })
    expect(port.accepted).toBe(false)
    expect(port.state).toBe(seed)
  })

  it('reports unsupported vendors without touching state', () => {
    const cisco = createLab('cisco', 'nat')
    const unsupported = applyNatChange(cisco, { action: 'add', port: 'wan', source: null })
    expect(unsupported.accepted).toBe(false)
    expect(unsupported.code).toBe('unsupported')
    expect(unsupported.state).toBe(cisco)
    expect(natCapability('mikrotik')).toBe(true)
    expect(natCapability('cisco')).toBe(false)
    expect(natCapability('huawei')).toBe(false)
  })

  it('allows the same RouterOS NAT edits during an upstream incident', () => {
    const upstream = createLab('mikrotik', 'upstream')
    const change = { action: 'add', port: 'wan', source: null } as const
    expect(previewNatChange(upstream, change).valid).toBe(true)
    const edited = applyNatChange(upstream, change)
    expect(edited.accepted).toBe(true)
    expect(edited.changed).toBe(true)
    expect(edited.state.nat).toHaveLength(2)
    expect(upstream.nat).toHaveLength(1)
  })

  it('previews canonical changes and diffs without mutating', () => {
    const seed = createLab('mikrotik', 'nat')
    const preview = previewNatChange(seed, { action: 'add', port: 'wan', source: '192.168.10.5/24' })
    expect(preview.valid).toBe(true)
    expect(preview.errors).toEqual([])
    expect(preview.change).toEqual({ action: 'add', port: 'wan', source: '192.168.10.0/24' })
    expect(preview.before).toHaveLength(seed.nat.length)
    expect(preview.after).toHaveLength(seed.nat.length + 1)
    expect(seed.nat).toHaveLength(1)

    const rejected = previewNatChange(seed, { action: 'remove', index: 9 })
    expect(rejected.valid).toBe(false)
    expect(rejected.errors[0]).toContain('Indeks')
    expect(rejected.after).toEqual(rejected.before)
  })

  it('keeps CLI and typed helper behavior equivalent', () => {
    const seed = createLab('mikrotik', 'nat')
    const addCli = executeCommand(seed, '/ip firewall nat add chain=srcnat action=masquerade out-interface=ether1 src-address=192.168.10.0/24').state
    const addHelper = applyNatChange(seed, { action: 'add', port: 'wan', source: '192.168.10.0/24' }).state
    expect(addHelper.nat).toEqual(addCli.nat)
    expect(configurationKey(addHelper)).toBe(configurationKey(addCli))

    const setCli = executeCommand(seed, '/ip firewall nat set 0 chain=srcnat action=masquerade out-interface=ether1 src-address=192.168.10.0/24').state
    const setHelper = applyNatChange(seed, { action: 'set', index: 0, source: '192.168.10.0/24' }).state
    expect(setHelper.nat).toEqual(setCli.nat)

    const keepCli = executeCommand(seed, '/ip firewall nat set 0 out-interface=ether2').state
    const keepHelper = applyNatChange(seed, { action: 'set', index: 0, port: 'lan' }).state
    expect(keepHelper.nat).toEqual(keepCli.nat)

    const removeCli = executeCommand(seed, '/ip firewall nat remove 0').state
    const removeHelper = applyNatChange(seed, { action: 'remove', index: 0 }).state
    expect(removeHelper.nat).toEqual(removeCli.nat)
  })

  it('preserves the existing RouterOS error strings', () => {
    const seed = createLab('mikrotik', 'nat')
    expect(executeCommand(seed, '/ip firewall nat remove 5').lines).toEqual(['failure: no such item'])
    expect(executeCommand(seed, '/ip firewall nat add chain=wrong action=masquerade out-interface=ether1').lines)
      .toEqual(['failure: specify chain=srcnat, action=masquerade, a valid out-interface and optional source prefix'])
    expect(executeCommand(seed, '/ip firewall nat add chain=srcnat action=masquerade out-interface=ether1 src-address=192.168.10.0/33').lines)
      .toEqual(['failure: specify chain=srcnat, action=masquerade, a valid out-interface and optional source prefix'])
  })
})

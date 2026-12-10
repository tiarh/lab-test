import { describe, expect, it } from 'vitest'
import {
  type LabState, type ScenarioId, type Vendor, LAB_ADDRESSES,
  createLab, executeClientCommand, executeCommand, getPrompt, getStatus, grade, probe,
} from './index'
import { revealDiagnosis } from './assessment'
import { migrateLegacyDiagnosticLine } from './legacy-diagnostics'

const vendors: Vendor[] = ['mikrotik', 'cisco', 'huawei']
const provision: Record<Vendor, string[]> = {
  mikrotik: [
    '/ip address add address=192.168.10.1/24 interface=ether2',
    '/ip address add address=203.0.113.2/30 interface=ether1',
    '/ip route add dst-address=0.0.0.0/0 gateway=203.0.113.1',
    '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
  ],
  cisco: [
    'enable', 'configure terminal', 'interface GigabitEthernet0/1',
    'ip address 192.168.10.1 255.255.255.0', 'ip nat inside', 'no shutdown', 'exit',
    'interface GigabitEthernet0/0', 'ip address 203.0.113.2 255.255.255.252',
    'ip nat outside', 'no shutdown', 'exit', 'ip route 0.0.0.0 0.0.0.0 203.0.113.1',
    'access-list 1 permit 192.168.10.0 0.0.0.255', 'ip nat inside source list 1 interface GigabitEthernet0/0 overload',
  ],
  huawei: [
    'system-view', 'interface GigabitEthernet0/0/1', 'ip address 192.168.10.1 255.255.255.0',
    'undo shutdown', 'quit', 'acl number 2000', 'rule 5 permit source 192.168.10.0 0.0.0.255', 'quit',
    'interface GigabitEthernet0/0/0', 'ip address 203.0.113.2 255.255.255.252', 'undo shutdown',
    'nat outbound 2000', 'quit', 'ip route-static 0.0.0.0 0.0.0.0 203.0.113.1',
  ],
}
const natRepair: Record<Vendor, (ip: string, mask: string) => string[]> = {
  mikrotik: (ip, mask) => [`/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade src-address=${ip}/${mask}`],
  cisco: (ip, mask) => ['enable', 'configure terminal', `access-list 1 permit ${ip} ${mask}`],
  huawei: (ip, mask) => ['system-view', 'acl number 2000', `rule 5 permit source ${ip} ${mask}`],
}
const wanRepair: Record<Vendor, string[]> = {
  mikrotik: ['/interface enable ether1'],
  cisco: ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'no shutdown'],
  huawei: ['system-view', 'interface GigabitEthernet0/0/0', 'undo shutdown'],
}
const routeCommands: Record<Vendor, (address: string, mask: string, next: string) => string[]> = {
  mikrotik: (address, mask, next) => [`/ip route add dst-address=${address}/${mask} gateway=${next}`],
  cisco: (address, mask, next) => ['enable', 'configure terminal', `ip route ${address} ${mask} ${next}`],
  huawei: (address, mask, next) => ['system-view', `ip route-static ${address} ${mask} ${next}`],
}
const shutdown: Record<Vendor, string[]> = {
  mikrotik: ['/interface disable ether1'],
  cisco: ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'shutdown'],
  huawei: ['system-view', 'interface GigabitEthernet0/0/0', 'shutdown'],
}

function run(state: LabState, commands: string[]) {
  return commands.reduce((current, input) => executeCommand(current, input).state, state)
}

describe.each(vendors)('%s', (vendor) => {
  it('configures a fresh router and validates both clients end to end', () => {
    const seed = createLab(vendor, 'provision')
    expect(probe(seed, 'gateway').status).toBe('failed')
    const state = run(seed, provision[vendor])
    expect(getStatus(state)).toEqual({ lan: true, wan: true, route: true, nat: true, dns: true })
    expect(probe(state, 'client-web', 'b').status).toBe('passed')
    expect(grade(state).passed).toBe(true)
    expect(grade(seed).passed).toBe(false)
  })

  it('isolates missing return-path NAT from a working router uplink', () => {
    const seed = createLab(vendor, 'nat')
    expect(probe(seed, 'gateway').status).toBe('passed')
    expect(probe(seed, 'router-internet').status).toBe('passed')
    expect(probe(seed, 'client-internet').status).toBe('failed')
    const hostMask = vendor === 'mikrotik' ? '32' : '0.0.0.0'
    const partial = run(seed, natRepair[vendor](LAB_ADDRESSES.clientA, hostMask))
    expect(probe(partial, 'client-web', 'a').status).toBe('passed')
    expect(probe(partial, 'client-web', 'b').status).toBe('failed')
    expect(grade(partial).passed).toBe(false)
    const subnetMask = vendor === 'mikrotik' ? '24' : '0.0.0.255'
    const repaired = run(seed, natRepair[vendor]('192.168.10.0', subnetMask))
    expect(grade(repaired).passed).toBe(true)
  })

  it('repairs an administratively down WAN without touching the LAN', () => {
    const seed = createLab(vendor, 'wan')
    expect(probe(seed, 'gateway').status).toBe('passed')
    expect(probe(seed, 'wan-gateway').status).toBe('failed')
    const repaired = run(seed, wanRepair[vendor])
    expect(repaired.ports.lan).toEqual(seed.ports.lan)
    expect(grade(repaired).passed).toBe(true)
  })

  it('installs an active route and respects longer-prefix overrides', () => {
    const seed = createLab(vendor, 'route')
    expect(probe(seed, 'wan-gateway').status).toBe('passed')
    expect(probe(seed, 'router-internet').status).toBe('failed')
    const mask = vendor === 'mikrotik' ? '0' : '0.0.0.0'
    const state = run(seed, routeCommands[vendor]('0.0.0.0', mask, LAB_ADDRESSES.gateway))
    expect(grade(state).passed).toBe(true)
    const hostMask = vendor === 'mikrotik' ? '32' : '255.255.255.255'
    const commands = routeCommands[vendor](LAB_ADDRESSES.web, hostMask, LAB_ADDRESSES.clientA)
    const broken = run(state, commands.slice(vendor === 'mikrotik' ? 0 : vendor === 'cisco' ? 2 : 1))
    expect(probe(broken, 'router-internet').status).toBe('failed')
    expect(probe(broken, 'client-dns').status).toBe('passed')
    expect(grade(broken).passed).toBe(false)
  })

  it.each(['provision', 'route'] as const)('requires a default route for %s even if both service IPs can be reached', (scenario) => {
    const seed = scenario === 'provision'
      ? run(createLab(vendor, scenario), provision[vendor])
      : createLab(vendor, scenario)
    const hostRoutes = [LAB_ADDRESSES.dns, LAB_ADDRESSES.web].map((ip) => ({
      destination: { ip, prefix: 32 },
      gateway: LAB_ADDRESSES.gateway,
    }))
    const state: LabState = { ...seed, routes: hostRoutes }
    expect(probe(state, 'client-web', 'a').status).toBe('passed')
    expect(probe(state, 'client-web', 'b').status).toBe('passed')
    expect(grade(state)).toMatchObject({ passed: false, detail: 'Konfigurasi belum memenuhi spesifikasi tiket.' })
    expect(getStatus(state).route).toBe(false)
  })

  it('requires the provisioning prefixes from the ticket even if traffic flows', () => {
    const state = run(createLab(vendor, 'provision'), provision[vendor])
    for (const port of ['lan', 'wan'] as const) {
      const wrongPrefix = structuredClone(state)
      const address = wrongPrefix.ports[port].address
      if (!address) throw new Error('Provisioning fixture lacks an address')
      address.prefix -= 1
      expect(probe(wrongPrefix, 'client-web', 'b').status).toBe('passed')
      expect(grade(wrongPrefix)).toMatchObject({ passed: false, detail: 'Konfigurasi belum memenuhi spesifikasi tiket.' })
    }
  })

  it('grades a DNS problem separately from IP connectivity', () => {
    const seed = createLab(vendor, 'dns')
    expect(probe(seed, 'client-internet').status).toBe('passed')
    expect(probe(seed, 'client-dns').status).toBe('failed')
    const partial = executeClientCommand(seed, `dns ${LAB_ADDRESSES.dns}`).state
    expect(probe(partial, 'client-web', 'a').status).toBe('passed')
    expect(grade(partial).passed).toBe(false)
    const complete = executeCommand(partial, `client b dns ${LAB_ADDRESSES.dns}`).state
    expect(grade(complete).passed).toBe(true)
  })

  it('passes upstream escalation with current evidence and a working route even after a config edit', () => {
    const seed = createLab(vendor, 'upstream')
    expect(probe(seed, 'wan-gateway').status).toBe('passed')
    expect(probe(seed, 'router-internet').status).toBe('failed')
    expect(grade(seed).passed).toBe(false)
    const options = { evidence: ['wan-gateway', 'router-internet'] } as const
    expect(grade(seed, options).passed).toBe(true)
    const changed = executeClientCommand(seed, 'dns 192.0.2.53').state
    expect(changed.clientDns.a).toBe('192.0.2.53')
    expect(grade(changed, options).passed).toBe(true)
    const noRoute = { ...changed, routes: [] }
    expect(probe(noRoute, 'wan-gateway').status).toBe('passed')
    expect(probe(noRoute, 'router-internet').status).toBe('failed')
    expect(grade(noRoute, options).passed).toBe(false)
  })

  it('keeps router and client config available even when upstream is failing', () => {
    const seed = createLab(vendor, 'upstream')
    const mode = run(seed, shutdown[vendor].slice(0, -1))
    const disabled = executeCommand(mode, shutdown[vendor].at(-1) ?? '')
    expect(disabled.state.ports.wan.up).toBe(false)
    expect(probe(disabled.state, 'wan-gateway').status).toBe('failed')
    expect(seed.ports.wan.up).toBe(true)
    expect(executeClientCommand(seed, 'dns 192.0.2.53', 'b').state.clientDns.b).toBe('192.0.2.53')
    expect(executeCommand(seed, 'client a dns 192.0.2.53').state.clientDns.a).toBe('192.0.2.53')
    expect(executeClientCommand(seed, 'ipconfig').lines.join('\n')).toContain(LAB_ADDRESSES.dns)
    if (vendor !== 'mikrotik') expect(getPrompt(mode)).not.toBe(getPrompt(seed))
  })
})

describe('CLI state and diagnostics', () => {
  it('preserves Cisco mode and config on invalid commands', () => {
    const seed = createLab('cisco', 'provision')
    expect(getPrompt(seed)).toBe('Router>')
    expect(executeCommand(seed, 'configure terminal').state).toBe(seed)
    const state = run(seed, ['enable', 'configure terminal', 'interface Gi0/0'])
    expect(getPrompt(state)).toBe('Router(config-if)#')
    expect(executeCommand(state, 'ip address 203.0.113.999 255.255.255.252').state).toBe(state)
    expect(executeCommand(state, 'ip address 203.0.113.2 255.255.0.255').state).toBe(state)
    expect(executeCommand(state, 'do show ip interface brief').lines.join('\n')).toContain('unassigned')
    const configured = executeCommand(state, 'ip address 203.0.113.2 255.255.255.252').state
    expect(executeCommand(configured, 'do show ip interface brief').lines.join('\n')).toContain(LAB_ADDRESSES.wan)
  })

  it('supports both absolute and relative RouterOS commands', () => {
    const seed = createLab('mikrotik', 'provision')
    const state = run(seed, ['/ip/address', 'add address=203.0.113.2/30 interface=ether1'])
    expect(getPrompt(state)).toContain('ip address')
    expect(executeCommand(state, 'print').lines.join('\n')).toContain(LAB_ADDRESSES.wan)
    expect(executeCommand(state, '/ping 203.0.113.1 count=3').lines.join('\n')).toContain('sent=3 received=3')
    expect(executeCommand(state, 'add address=203.0.113.3/33 interface=ether1').state).toBe(state)
  })

  it('shows Huawei ACL mode and persistent rule edits', () => {
    const state = run(createLab('huawei', 'nat'), ['system-view', 'acl number 2000', 'rule 5 permit source 192.168.10.0 0.0.0.255'])
    expect(getPrompt(state)).toBe('[Huawei-acl-basic-2000]')
    expect(executeCommand(state, 'display acl 2000').lines.join('\n')).toContain('192.168.10.0 0.0.0.255')
    expect(executeCommand(state, 'rule 5 permit source 192.168.0.0 0.255.0.255').state).toBe(state)
    expect(getPrompt(executeCommand(state, 'return').state)).toBe('<Huawei>')
  })

  it('traces a reachable first hop only when the route actually selects it', () => {
    const destination = `/tool traceroute ${LAB_ADDRESSES.web}`
    const noRoute = executeCommand(createLab('mikrotik', 'route'), destination).lines
    const upstream = executeCommand(createLab('mikrotik', 'upstream'), destination).lines
    expect(noRoute).toEqual([`Tracing route to ${LAB_ADDRESSES.web}`, '1  *'])
    expect(upstream).toEqual([`Tracing route to ${LAB_ADDRESSES.web}`, `1  ${LAB_ADDRESSES.gateway}`, '2  *'])
  })
})

describe('raw probe output and assessment explanations', () => {
  const cases: [ScenarioId, string][] = [
    ['provision', 'tanpa konfigurasi IPv4'],
    ['nat', 'Translasi sumber tidak mencakup subnet PC pelanggan'],
    ['wan', 'Interface WAN dinonaktifkan secara administratif'],
    ['route', 'Default route menunjuk ke next hop yang salah'],
    ['dns', 'Alamat resolver DNS pada kedua PC keliru'],
    ['upstream', 'Gangguan berada di sisi upstream ISP'],
  ]

  it.each(cases)('exposes only raw output before explaining %s', (scenario, explanation) => {
    const state = createLab('mikrotik', scenario)
    const result = probe(state, 'client-web')
    expect(result).toEqual({ status: 'failed', rawOutput: 'curl: (28) Connection timed out' })
    expect(grade(state).detail).not.toContain(explanation)
    expect(revealDiagnosis(state)).toContain(explanation)
  })

  it.each(vendors)('prints observations and shared help on the %s client console', (vendor) => {
    const nat = createLab(vendor, 'nat')
    const dns = createLab(vendor, 'dns')
    const host = LAB_ADDRESSES.domain
    const unknownHost = `Ping request could not find host ${host}.`
    expect(executeClientCommand(nat, `ping ${host}`).lines).toEqual([unknownHost])
    expect(executeClientCommand(dns, `ping ${host}`).lines).toEqual([unknownHost])
    expect(executeClientCommand(nat, `nslookup ${host}`).lines).toEqual([`nslookup: can't resolve '${host}'`])
    expect(executeClientCommand(dns, `nslookup ${host}`).lines).toEqual([`nslookup: can't resolve '${host}'`])
    expect(executeClientCommand(nat, `curl ${host}`).lines).toEqual(['curl: (28) Connection timed out'])
    expect(executeClientCommand(dns, `curl ${host}`).lines).toEqual(['curl: (28) Connection timed out'])
    expect(executeClientCommand(nat, '?').lines).toEqual(executeClientCommand(dns, '?').lines)
    expect(executeClientCommand(dns, `ping ${LAB_ADDRESSES.web}`).lines[0]).toContain('Reply from')
  })

  it('migrates exact generated messages while preserving command and configuration lines', () => {
    const nat = 'Trafik PC keluar tanpa translasi sumber yang sesuai. ISP tidak memiliki rute balik.'
    expect(migrateLegacyDiagnosticLine(nat)).toBe('Request timed out.')
    expect(migrateLegacyDiagnosticLine('DNS: ' + nat)).toContain("can't resolve")
    expect(migrateLegacyDiagnosticLine('Resolver 198.51.100.54 tidak tersedia di lab.')).toBe('Request timed out.')
    expect(migrateLegacyDiagnosticLine('PC-B> nslookup status.lab.test')).toBe('PC-B> nslookup status.lab.test')
    expect(migrateLegacyDiagnosticLine('DNS: 198.51.100.54')).toBe('DNS: 198.51.100.54')
    expect(migrateLegacyDiagnosticLine('Tiket ini hanya mengizinkan diagnosis. Rekam bukti dan eskalasi tanpa mengubah konfigurasi.'))
      .toBe('Perubahan konfigurasi tidak diterapkan.')
    expect(migrateLegacyDiagnosticLine('Tiket ini hanya mengizinkan pemeriksaan. Perubahan konfigurasi tidak diterapkan.'))
      .toBe('Perubahan konfigurasi tidak diterapkan.')
  })
})

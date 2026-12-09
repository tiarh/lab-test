export type Vendor = 'mikrotik' | 'cisco' | 'huawei'
export type ScenarioId = 'provision' | 'nat' | 'wan' | 'route' | 'dns' | 'upstream'
export type ProbeId = 'gateway' | 'wan-gateway' | 'router-internet' | 'client-internet' | 'client-dns' | 'client-web'
export type ProbeStatus = 'passed' | 'failed'
export type ProbeResult = { status: ProbeStatus; rawOutput: string }
export type ClientId = 'a' | 'b'
export type PortId = 'wan' | 'lan'

export const LAB_ADDRESSES = {
  clientA: '192.168.10.10',
  clientB: '192.168.10.20',
  lan: '192.168.10.1',
  lanPrefix: 24,
  wan: '203.0.113.2',
  wanPrefix: 30,
  gateway: '203.0.113.1',
  dns: '198.51.100.53',
  web: '198.51.100.80',
  domain: 'status.lab.test',
} as const

export const VENDOR_PORTS: Record<Vendor, Record<PortId, string>> = {
  mikrotik: { wan: 'ether1', lan: 'ether2' },
  cisco: { wan: 'GigabitEthernet0/0', lan: 'GigabitEthernet0/1' },
  huawei: { wan: 'GigabitEthernet0/0/0', lan: 'GigabitEthernet0/0/1' },
}

export type Cidr = { ip: string; prefix: number }
export type PortConfig = { up: boolean; address: Cidr | null; role: 'inside' | 'outside' | null }
export type StaticRoute = { destination: Cidr; gateway: string }
export type NatRule = { port: PortId; source: Cidr | null; acl: string | null }
export type AclRule = { sequence: number; source: Cidr }
export type TerminalMode = 'exec' | 'privileged' | 'config' | 'interface' | 'acl'

export interface LabState {
  vendor: Vendor
  scenario: ScenarioId
  ports: Record<PortId, PortConfig>
  routes: StaticRoute[]
  nat: NatRule[]
  acl: Record<string, AclRule[]>
  clientDns: Record<ClientId, string>
  upstream: boolean
  mode: TerminalMode
  selectedPort: PortId | null
  selectedAcl: string | null
  menu: string
}

export const PORTS: PortId[] = ['wan', 'lan']
export const CLIENTS: ClientId[] = ['a', 'b']
export const DEFAULT_ROUTE: Cidr = { ip: '0.0.0.0', prefix: 0 }
export const DIAGNOSIS_ONLY = 'Tiket ini hanya mengizinkan pemeriksaan. Perubahan konfigurasi tidak diterapkan.'

export function configurationKey({ ports, routes, nat, acl, clientDns }: LabState): string {
  return JSON.stringify({ ports, routes, nat, acl, clientDns })
}

export function ipv4(value: string): number | null {
  const parts = value.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)) {
    return null
  }
  return parts.reduce((result, part) => result * 256 + Number(part), 0)
}

function ipString(value: number): string {
  return [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.')
}

function bits(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
}

export function netmask(prefix: number): string {
  return ipString(bits(prefix))
}

export function wildcard(prefix: number): string {
  return ipString((~bits(prefix)) >>> 0)
}

export function prefixLength(value: string, isWildcard = false): number | null {
  const numeric = ipv4(value)
  if (numeric === null) {
    return null
  }
  const candidate = isWildcard ? (~numeric) >>> 0 : numeric
  for (let prefix = 0; prefix <= 32; prefix++) {
    if (bits(prefix) === candidate) {
      return prefix
    }
  }
  return null
}

export function parseCidr(value: string): Cidr | null {
  const match = value.match(/^([^/]+)\/(\d{1,2})$/)
  if (!match || ipv4(match[1]) === null || Number(match[2]) > 32) {
    return null
  }
  return { ip: match[1], prefix: Number(match[2]) }
}

export function network(cidr: Cidr): Cidr {
  return { ip: ipString(((ipv4(cidr.ip) ?? 0) & bits(cidr.prefix)) >>> 0), prefix: cidr.prefix }
}

export function includes(cidr: Cidr, value: string): boolean {
  const address = ipv4(value)
  const base = ipv4(cidr.ip)
  return address !== null && base !== null && (address & bits(cidr.prefix)) === (base & bits(cidr.prefix))
}

export function sameNetwork(left: Cidr, right: Cidr): boolean {
  return left.prefix === right.prefix && includes(left, right.ip)
}

export function formatCidr(cidr: Cidr): string {
  return `${cidr.ip}/${cidr.prefix}`
}

export function portId(state: LabState, name: string): PortId | undefined {
  const normalized = name.toLowerCase().replace(/^gi(?=\d)/, 'gigabitethernet')
  return PORTS.find((port) => VENDOR_PORTS[state.vendor][port].toLowerCase() === normalized)
}

export function createLab(vendor: Vendor, scenario: ScenarioId): LabState {
  const initial = scenario === 'provision'
  const badNat = scenario === 'nat' ? '192.168.20.0' : '192.168.10.0'
  const aclName = vendor === 'cisco' ? '1' : '2000'
  const natSource = { ip: badNat, prefix: 24 }
  return {
    vendor,
    scenario,
    ports: {
      wan: {
        up: scenario !== 'wan' && (!initial || vendor === 'mikrotik'),
        address: initial ? null : { ip: LAB_ADDRESSES.wan, prefix: LAB_ADDRESSES.wanPrefix },
        role: !initial && vendor === 'cisco' ? 'outside' : null,
      },
      lan: {
        up: !initial || vendor === 'mikrotik',
        address: initial ? null : { ip: LAB_ADDRESSES.lan, prefix: LAB_ADDRESSES.lanPrefix },
        role: !initial && vendor === 'cisco' ? 'inside' : null,
      },
    },
    routes: initial ? [] : [{
      destination: { ...DEFAULT_ROUTE },
      gateway: scenario === 'route' ? '203.0.113.5' : LAB_ADDRESSES.gateway,
    }],
    acl: initial || vendor === 'mikrotik' ? {} : { [aclName]: [{ sequence: 5, source: natSource }] },
    nat: initial ? [] : [{
      port: 'wan',
      source: vendor === 'mikrotik' ? natSource : null,
      acl: vendor === 'mikrotik' ? null : aclName,
    }],
    clientDns: {
      a: scenario === 'dns' ? '198.51.100.54' : LAB_ADDRESSES.dns,
      b: scenario === 'dns' ? '198.51.100.54' : LAB_ADDRESSES.dns,
    },
    upstream: scenario !== 'upstream',
    mode: 'exec',
    selectedPort: null,
    selectedAcl: null,
    menu: '',
  }
}

export function clientIp(client: ClientId): string {
  return client === 'b' ? LAB_ADDRESSES.clientB : LAB_ADDRESSES.clientA
}

function lanReachable(state: LabState, client: ClientId): boolean {
  const { up, address } = state.ports.lan
  return up && !!address && address.ip === LAB_ADDRESSES.lan && includes(address, clientIp(client))
}

function wanReachable(state: LabState): boolean {
  const { up, address } = state.ports.wan
  const providerNetwork = { ip: LAB_ADDRESSES.gateway, prefix: LAB_ADDRESSES.wanPrefix }
  return up && !!address && includes(address, LAB_ADDRESSES.gateway) &&
    includes(providerNetwork, address.ip) && address.ip === LAB_ADDRESSES.wan
}

function connectedPort(state: LabState, address: string): PortId | undefined {
  return PORTS.find((port) => {
    const config = state.ports[port]
    return config.up && !!config.address && includes(config.address, address)
  })
}

export function routeIsActive(state: LabState, route: StaticRoute): boolean {
  const port = connectedPort(state, route.gateway)
  return !!port && state.ports[port].address?.ip !== route.gateway
}

function routeDestination(state: LabState, destination: string): StaticRoute | undefined {
  const route = state.routes
    .filter((entry) => includes(entry.destination, destination) && routeIsActive(state, entry))
    .sort((a, b) => b.destination.prefix - a.destination.prefix)[0]
  const directlyConnected = connectedPort(state, destination)
  const connectedPrefix = directlyConnected ? state.ports[directlyConnected].address?.prefix ?? -1 : -1
  return route && route.destination.prefix > connectedPrefix ? route : undefined
}

export function validWanRoute(state: LabState, destination: string): boolean {
  return routeDestination(state, destination)?.gateway === LAB_ADDRESSES.gateway
}

function usableDefaultRoute(state: LabState): boolean {
  const selected = state.routes.find((route) => route.destination.prefix === 0 && routeIsActive(state, route))
  return wanReachable(state) && selected?.gateway === LAB_ADDRESSES.gateway
}

function natMatches(state: LabState, client: ClientId): boolean {
  const sourceIp = clientIp(client)
  if (state.vendor === 'cisco' && (state.ports.lan.role !== 'inside' || state.ports.wan.role !== 'outside')) {
    return false
  }
  return state.nat.some((rule) => rule.port === 'wan' &&
    (!rule.source || includes(rule.source, sourceIp)) &&
    (!rule.acl || state.acl[rule.acl]?.some((entry) => includes(entry.source, sourceIp))))
}

export function canPing(state: LabState, destination: string, client?: ClientId): boolean {
  if (client && !lanReachable(state, client)) {
    return false
  }
  if (destination === LAB_ADDRESSES.lan) {
    return state.ports.lan.up && state.ports.lan.address?.ip === destination
  }
  if (destination === LAB_ADDRESSES.gateway || destination === LAB_ADDRESSES.wan) {
    return wanReachable(state) && (!client || destination === LAB_ADDRESSES.wan || natMatches(state, client))
  }
  return (destination === LAB_ADDRESSES.web || destination === LAB_ADDRESSES.dns) &&
    wanReachable(state) && validWanRoute(state, destination) && (!client || natMatches(state, client)) && state.upstream
}

function probePassed(state: LabState, id: ProbeId, client: ClientId): boolean {
  switch (id) {
    case 'gateway':
      return canPing(state, LAB_ADDRESSES.lan, client)
    case 'wan-gateway':
      return canPing(state, LAB_ADDRESSES.gateway)
    case 'router-internet':
      return canPing(state, LAB_ADDRESSES.web)
    case 'client-internet':
      return canPing(state, LAB_ADDRESSES.web, client)
    case 'client-dns':
    case 'client-web': {
      const dns = state.clientDns[client]
      return dns === LAB_ADDRESSES.dns && canPing(state, dns, client) &&
        (id === 'client-dns' || canPing(state, LAB_ADDRESSES.web, client))
    }
  }
}

export function probeOutput(id: ProbeId, status: ProbeStatus): string {
  const passed = status === 'passed'
  if (id === 'client-dns') {
    return passed
      ? `${LAB_ADDRESSES.domain}: ${LAB_ADDRESSES.web}`
      : `nslookup: can't resolve '${LAB_ADDRESSES.domain}'`
  }
  if (id === 'client-web') {
    return passed ? 'HTTP 200 OK' : 'curl: (28) Connection timed out'
  }
  const destination = id === 'gateway' ? LAB_ADDRESSES.lan : id === 'wan-gateway' ? LAB_ADDRESSES.gateway : LAB_ADDRESSES.web
  return passed ? `Reply from ${destination}: bytes=32` : `Ping ${destination}: Request timed out.`
}

export function probe(state: LabState, id: ProbeId, client: ClientId = 'a'): ProbeResult {
  const status = probePassed(state, id, client) ? 'passed' : 'failed'
  return { status, rawOutput: probeOutput(id, status) }
}

export function getStatus(state: LabState) {
  return {
    lan: CLIENTS.every((client) => lanReachable(state, client)),
    wan: wanReachable(state),
    route: usableDefaultRoute(state),
    nat: CLIENTS.every((client) => natMatches(state, client)),
    dns: CLIENTS.every((client) => state.clientDns[client] === LAB_ADDRESSES.dns),
  }
}

export interface GradeOptions {
  escalated?: boolean
  evidence?: readonly ProbeId[]
}

export function grade(state: LabState, options: GradeOptions = {}): { passed: boolean; detail: string } {
  if (state.scenario === 'upstream') {
    const baseline = createLab(state.vendor, 'upstream')
    const complete = options.evidence?.includes('wan-gateway') && options.evidence.includes('router-internet')
    if (configurationKey(state) !== configurationKey(baseline)) {
      return { passed: false, detail: 'Pulihkan konfigurasi awal router dan PC sebelum eskalasi.' }
    }
    if (!complete || !probePassed(state, 'wan-gateway', 'a') || probePassed(state, 'router-internet', 'a')) {
      return { passed: false, detail: 'Rekam bukti pengujian gateway WAN dan tujuan internet dari router.' }
    }
    return options.escalated
      ? { passed: true, detail: 'Lulus. Eskalasi ke ISP tepat.' }
      : { passed: false, detail: 'Bukti cukup. Pilih eskalasi ke ISP dan lengkapi handover.' }
  }
  if (state.scenario === 'provision') {
    const lan = state.ports.lan.address
    const wan = state.ports.wan.address
    if (lan?.ip !== LAB_ADDRESSES.lan || lan.prefix !== LAB_ADDRESSES.lanPrefix ||
      wan?.ip !== LAB_ADDRESSES.wan || wan.prefix !== LAB_ADDRESSES.wanPrefix) {
      return { passed: false, detail: 'Konfigurasi belum memenuhi spesifikasi tiket.' }
    }
  }
  if ((state.scenario === 'provision' || state.scenario === 'route') && !usableDefaultRoute(state)) {
    return { passed: false, detail: 'Konfigurasi belum memenuhi spesifikasi tiket.' }
  }
  const router = probe(state, 'router-internet')
  if (router.status === 'failed') {
    return { passed: false, detail: `Router: ${router.rawOutput}` }
  }
  for (const client of CLIENTS) {
    const failed = (['gateway', 'client-internet', 'client-dns', 'client-web'] as const)
      .map((id) => probe(state, id, client)).find((result) => result.status === 'failed')
    if (failed) {
      return { passed: false, detail: `PC ${client.toUpperCase()}: ${failed.rawOutput}` }
    }
  }
  return { passed: true, detail: 'Lulus. Kedua PC bisa mencapai gateway, akses IP, resolusi DNS, dan layanan web simulasi.' }
}

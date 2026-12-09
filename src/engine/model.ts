export type Vendor = 'mikrotik' | 'cisco' | 'huawei'
export type ScenarioId = 'provision' | 'nat' | 'wan' | 'route' | 'dns' | 'upstream'
export type ProbeId = 'gateway' | 'wan-gateway' | 'router-internet' | 'client-internet' | 'client-dns' | 'client-web'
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
export const DIAGNOSIS_ONLY = 'Tiket ini hanya mengizinkan diagnosis. Rekam bukti dan eskalasi tanpa mengubah konfigurasi.'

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

type ProbeResult = { ok: boolean; detail: string }

function status(ok: boolean, pass: string, fail: string): ProbeResult {
  return { ok, detail: ok ? pass : fail }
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

export function pingDestination(state: LabState, destination: string, client?: ClientId): ProbeResult {
  if (client && !lanReachable(state, client)) {
    return { ok: false, detail: 'PC tidak dapat mencapai gateway LAN. Periksa link dan alamat LAN.' }
  }
  if (destination === LAB_ADDRESSES.lan) {
    return status(state.ports.lan.up && state.ports.lan.address?.ip === destination,
      'Gateway LAN menjawab ping.', 'Gateway LAN tidak menjawab ping.')
  }
  if (destination === LAB_ADDRESSES.gateway || destination === LAB_ADDRESSES.wan) {
    if (!wanReachable(state)) {
      return { ok: false, detail: 'Link atau alamat WAN belum bisa menjangkau gateway ISP.' }
    }
    const ok = !client || destination === LAB_ADDRESSES.wan || natMatches(state, client)
    return status(ok, 'Endpoint WAN menjawab ping.', 'ISP tidak memiliki rute balik ke alamat privat PC.')
  }
  if (destination !== LAB_ADDRESSES.web && destination !== LAB_ADDRESSES.dns) {
    return { ok: false, detail: 'Alamat tujuan tidak tersedia pada topologi lab.' }
  }
  if (!wanReachable(state)) {
    return { ok: false, detail: 'Gateway ISP belum bisa dijangkau dari WAN.' }
  }
  if (!validWanRoute(state, destination)) {
    return { ok: false, detail: 'Rute ke tujuan tidak mengarah ke gateway ISP yang aktif.' }
  }
  if (client && !natMatches(state, client)) {
    return { ok: false, detail: 'Trafik PC keluar tanpa translasi sumber yang sesuai. ISP tidak memiliki rute balik.' }
  }
  return status(state.upstream, 'Tujuan simulasi menjawab ping.', 'Gateway ISP menjawab. Tujuan di sisi upstream belum bisa dijangkau.')
}

export function probe(state: LabState, id: ProbeId, client: ClientId = 'a'): ProbeResult {
  switch (id) {
    case 'gateway':
      return pingDestination(state, LAB_ADDRESSES.lan, client)
    case 'wan-gateway':
      return pingDestination(state, LAB_ADDRESSES.gateway)
    case 'router-internet':
      return pingDestination(state, LAB_ADDRESSES.web)
    case 'client-internet':
      return pingDestination(state, LAB_ADDRESSES.web, client)
    case 'client-dns':
    case 'client-web': {
      const dns = state.clientDns[client]
      const reply = pingDestination(state, dns, client)
      if (dns !== LAB_ADDRESSES.dns || !reply.ok) {
        return { ok: false, detail: dns === LAB_ADDRESSES.dns ? reply.detail : `Resolver ${dns} tidak tersedia di lab.` }
      }
      if (id === 'client-dns') {
        return { ok: true, detail: `${LAB_ADDRESSES.domain} → ${LAB_ADDRESSES.web}` }
      }
      const web = pingDestination(state, LAB_ADDRESSES.web, client)
      return web.ok ? { ok: true, detail: `HTTP 200 dari ${LAB_ADDRESSES.domain}.` } : web
    }
  }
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
    if (!complete || !probe(state, 'wan-gateway').ok || probe(state, 'router-internet').ok) {
      return { passed: false, detail: 'Rekam bukti pengujian gateway WAN dan tujuan internet dari router.' }
    }
    return options.escalated
      ? { passed: true, detail: 'Lulus. Bukti menunjukkan anomali di luar router pelanggan. Eskalasi ke ISP tepat.' }
      : { passed: false, detail: 'Bukti cukup. Pilih eskalasi ke ISP dan lengkapi handover.' }
  }
  if (state.scenario === 'provision') {
    const lan = state.ports.lan.address
    const wan = state.ports.wan.address
    if (lan?.ip !== LAB_ADDRESSES.lan || lan.prefix !== LAB_ADDRESSES.lanPrefix ||
      wan?.ip !== LAB_ADDRESSES.wan || wan.prefix !== LAB_ADDRESSES.wanPrefix) {
      return { passed: false, detail: 'Gunakan alamat dan prefix LAN/WAN sesuai spesifikasi tiket provisioning.' }
    }
  }
  if ((state.scenario === 'provision' || state.scenario === 'route') && !usableDefaultRoute(state)) {
    return { passed: false, detail: 'Pasang default route IPv4 yang aktif melalui next hop ISP.' }
  }
  if (!probe(state, 'router-internet').ok) {
    return { passed: false, detail: 'Router belum mencapai tujuan simulasi. Periksa WAN dan routing.' }
  }
  for (const client of CLIENTS) {
    const failed = (['gateway', 'client-internet', 'client-dns', 'client-web'] as const)
      .map((id) => probe(state, id, client)).find((result) => !result.ok)
    if (failed) {
      return { passed: false, detail: `PC ${client.toUpperCase()}: ${failed.detail}` }
    }
  }
  return { passed: true, detail: 'Lulus. Kedua PC bisa mencapai gateway, akses IP, resolusi DNS, dan layanan web simulasi.' }
}

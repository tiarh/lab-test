import { applyNatChange, type NatChange } from './changes'
import { type Command, UNSUPPORTED, routeChange, setAddress } from './configuration'
import { pingLines, traceLines } from './diagnostics'
import {
  type LabState,
  PORTS, VENDOR_PORTS, formatCidr, ipv4, network, parseCidr, portId, routeIsActive,
} from './model'

const IFACES = VENDOR_PORTS.mikrotik
const MENUS = ['/interface', '/ip', '/ip/address', '/ip/route', '/ip/firewall', '/ip/firewall/nat', '/tool']

function parameters(tokens: string[], allowed: string[]): Record<string, string> | null {
  const values: Record<string, string> = {}
  for (const token of tokens) {
    const match = token.match(/^([a-z-]+)=(\S+)$/)
    if (!match || !allowed.includes(match[1]) || Object.hasOwn(values, match[1])) return null
    values[match[1]] = match[2]
  }
  return values
}

function print(state: LabState, path: string): string[] {
  if (path === '/interface') {
    return ['Flags: X - disabled, R - running', '#    NAME', ...PORTS.map((port, index) =>
      `${index} ${state.ports[port].up ? 'R' : 'X'}  ${IFACES[port]}`)]
  }
  if (path === '/ip/address') {
    return ['#    ADDRESS              NETWORK           INTERFACE', ...PORTS.flatMap((port, index) => {
      const address = state.ports[port].address
      return address ? [`${index}    ${formatCidr(address).padEnd(21)}${network(address).ip.padEnd(18)}${IFACES[port]}`] : []
    })]
  }
  if (path === '/ip/route') {
    return ['Flags: A - ACTIVE; s - STATIC; c - CONNECTED', '   DST-ADDRESS          GATEWAY',
      ...PORTS.flatMap((port) => {
        const config = state.ports[port]
        return config.up && config.address
          ? [`Ac ${formatCidr(network(config.address)).padEnd(21)}${IFACES[port]}`] : []
      }),
      ...state.routes.map((route, index) => `${index} ${routeIsActive(state, route) ? 'As' : ' s'} ${formatCidr(route.destination).padEnd(21)}${route.gateway}`)]
  }
  if (path === '/ip/firewall/nat') {
    return ['Flags: X - disabled, I - invalid', ...state.nat.map((rule, index) =>
      `${index}  chain=srcnat action=masquerade out-interface=${IFACES[rule.port]}${rule.source ? ` src-address=${formatCidr(rule.source)}` : ''}`)]
  }
  return [UNSUPPORTED]
}

function exportConfiguration(state: LabState): string[] {
  return [
    '/interface',
    ...PORTS.map((port) => `${state.ports[port].up ? 'enable' : 'disable'} ${IFACES[port]}`),
    '/ip address',
    ...PORTS.flatMap((port) => {
      const address = state.ports[port].address
      return address ? [`add address=${formatCidr(address)} interface=${IFACES[port]}`] : []
    }),
    '/ip route',
    ...state.routes.map((route) => `add dst-address=${formatCidr(route.destination)} gateway=${route.gateway}`),
    '/ip firewall nat',
    ...state.nat.map((rule) =>
      `add chain=srcnat action=masquerade out-interface=${IFACES[rule.port]}${rule.source ? ` src-address=${formatCidr(rule.source)}` : ''}`),
  ]
}

function natConfig(state: LabState, action: string, tokens: string[]): string[] {
  const indexed = action === 'remove' || action === 'set'
  const index = indexed && /^\d+$/.test(tokens[0] ?? '') ? Number(tokens[0]) : -1
  const existing = state.nat[index]
  if (indexed && !existing) return ['failure: no such item']
  if (action === 'remove' && tokens.length === 1) {
    return commitNat(state, { action: 'remove', index })
  }
  if (action !== 'add' && action !== 'set') return [UNSUPPORTED]
  const fields = parameters(indexed ? tokens.slice(1) : tokens, ['chain', 'action', 'out-interface', 'src-address'])
  if (!fields) return ['expected supported parameter=value arguments']
  const chain = fields.chain ?? (existing ? 'srcnat' : '')
  const translation = fields.action ?? (existing ? 'masquerade' : '')
  const port = fields['out-interface'] ? portId(state, fields['out-interface']) : existing?.port
  const source = fields['src-address'] ? parseCidr(fields['src-address']) : existing?.source ?? null
  if (chain !== 'srcnat' || translation !== 'masquerade' || !port || (fields['src-address'] && !source)) {
    return ['failure: specify chain=srcnat, action=masquerade, a valid out-interface and optional source prefix']
  }
  const canonicalSource = source ? formatCidr(network(source)) : null
  const change: NatChange = indexed
    ? { action: 'set', index, port, ...(fields['src-address'] ? { source: canonicalSource } : {}) }
    : { action: 'add', port, source: canonicalSource }
  return commitNat(state, change)
}

function commitNat(state: LabState, change: NatChange): string[] {
  const result = applyNatChange(state, change)
  if (result.accepted) {
    state.nat = result.state.nat
  }
  return result.lines
}

export function mikrotikPrompt(state: LabState): string {
  return `[admin@MikroTik] ${state.menu && `${state.menu.replaceAll('/', ' ').trim()} ` }>`
}

export function runMikrotik(state: LabState, input: Command): string[] {
  const { lower, text } = input
  if (text === '..') {
    state.menu = state.menu.slice(0, state.menu.lastIndexOf('/'))
    return []
  }
  if (text === '/') {
    state.menu = ''
    return []
  }
  if (text === '?') {
    return ['Menu: /interface · /ip address · /ip route · /ip firewall nat · /tool traceroute · /ping · /export']
  }
  const standalone = lower[0].replace(/^\//, '')
  if (standalone === 'ping' && lower.length >= 2 && lower.length <= 3) {
    const fields = parameters(lower.slice(2), ['count'])
    if (!fields || (fields.count && !/^[1-5]$/.test(fields.count))) return ['Use count=1 through count=5.']
    const destination = lower[1].replace(/^address=/, '')
    return pingLines(state, destination, undefined, Number(fields.count ?? 1))
  }
  if (standalone === 'export' && lower.length === 1) return exportConfiguration(state)
  const explicit = text.startsWith('/')
  const tokens = lower.flatMap((word, index) => index === 0 && explicit ? word.split('/').filter(Boolean) : [word])
  const fullPath = explicit ? tokens : [...state.menu.split('/').filter(Boolean), ...tokens]
  if (fullPath.length === 0) return []
  const candidate = `/${fullPath.join('/')}`
  if (MENUS.includes(candidate)) {
    state.menu = candidate
    return []
  }
  const menu = MENUS.filter((path) => candidate.startsWith(`${path}/`)).sort((a, b) => b.length - a.length)[0]
  if (!menu) return [UNSUPPORTED]
  const [action, ...arguments_] = fullPath.slice(menu.split('/').length - 1)
  if (action === 'print' && (arguments_.length === 0 || (arguments_.length === 1 && arguments_[0] === 'detail'))) {
    return print(state, menu)
  }
  if (menu === '/tool' && action === 'traceroute' && arguments_.length === 1) {
    return traceLines(state, arguments_[0].replace(/^address=/, ''))
  }
  if (menu === '/interface' && (action === 'enable' || action === 'disable') && arguments_.length === 1) {
    const port = portId(state, arguments_[0].replace(/^numbers=/, ''))
    if (!port) return ['failure: no such interface; use ether1 or ether2']
    state.ports[port].up = action === 'enable'
    return []
  }
  if (menu === '/ip/address' && action === 'add') {
    const fields = parameters(arguments_, ['address', 'interface'])
    if (!fields) return ['expected supported parameter=value arguments']
    const port = portId(state, fields.interface ?? '')
    const address = parseCidr(fields.address ?? '')
    return port && address ? setAddress(state, port, address) : ['failure: specify a valid IPv4 prefix and interface']
  }
  if (menu === '/ip/route') {
    if (action === 'remove' && arguments_.length === 1 && /^\d+$/.test(arguments_[0])) {
      const index = Number(arguments_[0])
      if (!state.routes[index]) return ['failure: no such item']
      state.routes.splice(index, 1)
      return []
    }
    if (action === 'add') {
      const fields = parameters(arguments_, ['dst-address', 'gateway'])
      const address = parseCidr(fields?.['dst-address'] ?? '0.0.0.0/0')
      const gateway = fields?.gateway
      return address && gateway && ipv4(gateway) !== null
        ? routeChange(state, address, gateway) : ['failure: specify a valid destination prefix and gateway']
    }
  }
  if (menu === '/ip/firewall/nat') {
    return natConfig(state, action, arguments_)
  }
  return [UNSUPPORTED]
}

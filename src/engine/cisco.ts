import {
  type Command, WRONG_MODE, UNSUPPORTED,
  aclChange, maskAddress, parseAddress, routeChange, routeConfig, routeDisplay, setAddress, setInterfaceNat,
} from './configuration'
import { pingLines, traceLines } from './diagnostics'
import { type LabState, PORTS, VENDOR_PORTS, formatCidr, network, portId, routeIsActive, wildcard } from './model'

const IFACES = VENDOR_PORTS.cisco

function show(state: LabState, text: string): string[] {
  if (text === 'show ip interface brief' || text === 'show ip int brief') {
    return ['Interface              IP-Address       Status                 Protocol', ...PORTS.map((port) => {
      const config = state.ports[port]
      const address = config.address?.ip ?? 'unassigned'
      return `${IFACES[port].padEnd(23)}${address.padEnd(17)}${(config.up ? 'up' : 'administratively down').padEnd(23)}${config.up ? 'up' : 'down'}`
    })]
  }
  if (text === 'show ip route') {
    const connected = PORTS.flatMap((port) => {
      const config = state.ports[port]
      return config.up && config.address ? [`C    ${formatCidr(network(config.address))} is directly connected, ${IFACES[port]}`] : []
    })
    const routes = state.routes.filter((route) => routeIsActive(state, route)).map((route) =>
      `S${route.destination.prefix === 0 ? '*' : ' '}   ${routeDisplay(route)}`)
    return ['Codes: C - connected, S - static, * - candidate default', ...connected, ...routes]
  }
  if (text === 'show access-lists' || text === 'show ip access-lists') {
    return Object.entries(state.acl).flatMap(([name, rules]) => [
      `Standard IP access list ${name}`,
      ...rules.map((rule) => `    ${rule.sequence} permit ${rule.source.ip}, wildcard bits ${wildcard(rule.source.prefix)}`),
    ])
  }
  if (text === 'show ip nat statistics') {
    const inside = PORTS.filter((port) => state.ports[port].role === 'inside')
    const outside = PORTS.filter((port) => state.ports[port].role === 'outside')
    return [
      `Inside interfaces: ${inside.map((port) => IFACES[port]).join(', ') || 'none'}`,
      `Outside interfaces: ${outside.map((port) => IFACES[port]).join(', ') || 'none'}`,
      'Dynamic mappings:',
      ...state.nat.map((rule) => `  access-list ${rule.acl} interface ${IFACES[rule.port]}`),
    ]
  }
  if (text === 'show running-config' || text === 'show run') {
    return [
      'Current configuration:',
      ...PORTS.flatMap((port) => {
        const config = state.ports[port]
        return [
          '!',
          `interface ${IFACES[port]}`,
          config.address ? ` ip address ${maskAddress(config.address)}` : ' no ip address',
          ...(config.role ? [` ip nat ${config.role}`] : []),
          ...(config.up ? [] : [' shutdown']),
        ]
      }),
      '!',
      ...state.routes.map((route) => `ip route ${routeConfig(route)}`),
      ...Object.entries(state.acl).flatMap(([name, rules]) => rules.map((rule) =>
        `access-list ${name} permit ${rule.source.ip} ${wildcard(rule.source.prefix)}`)),
      ...state.nat.map((rule) => `ip nat inside source list ${rule.acl} interface ${IFACES[rule.port]} overload`),
      'end',
    ]
  }
  return [UNSUPPORTED]
}

export function ciscoPrompt(state: LabState): string {
  switch (state.mode) {
    case 'exec': return 'Router>'
    case 'privileged': return 'Router#'
    case 'interface': return 'Router(config-if)#'
    default: return 'Router(config)#'
  }
}

export function runCisco(state: LabState, input: Command): string[] {
  const { text, lower } = input
  const configuring = state.mode === 'config' || state.mode === 'interface'
  if (text === 'enable' || text === 'en') {
    if (state.mode !== 'exec') return [WRONG_MODE]
    state.mode = 'privileged'
    return []
  }
  if (text === 'disable') {
    if (state.mode !== 'privileged') return [WRONG_MODE]
    state.mode = 'exec'
    return []
  }
  if (text === 'configure terminal' || text === 'conf t') {
    if (state.mode !== 'privileged') return [WRONG_MODE]
    state.mode = 'config'
    return ['Enter configuration commands, one per line. End with CNTL/Z.']
  }
  if (text === 'end') {
    if (!configuring) return [WRONG_MODE]
    state.mode = 'privileged'
    state.selectedPort = null
    return []
  }
  if (text === 'exit') {
    if (state.mode === 'interface') {
      state.mode = 'config'
      state.selectedPort = null
    } else if (state.mode === 'config') {
      state.mode = 'privileged'
    } else if (state.mode === 'privileged') {
      state.mode = 'exec'
    }
    return []
  }
  if (text === '?') {
    return configuring
      ? ['interface · ip address · ip route · ip nat · access-list · do show · end']
      : ['enable · configure terminal · show ip interface brief · show ip route · show running-config · ping · traceroute']
  }
  if (lower[0] === 'show') {
    return configuring ? [WRONG_MODE] : show(state, text)
  }
  if (text.startsWith('do show ')) {
    return configuring ? show(state, text.slice(3)) : [WRONG_MODE]
  }
  const probeTokens = lower[0] === 'do' && configuring ? lower.slice(1) : lower
  if (probeTokens.length === 2 && (probeTokens[0] === 'ping' || probeTokens[0] === 'traceroute')) {
    if (configuring && lower[0] !== 'do') return [WRONG_MODE]
    return probeTokens[0] === 'ping' ? pingLines(state, probeTokens[1]) : traceLines(state, probeTokens[1])
  }

  if ((lower[0] === 'interface' || lower[0] === 'int') && lower.length === 2) {
    if (!configuring) return [WRONG_MODE]
    const selected = portId(state, lower[1])
    if (!selected) return ['% Invalid interface type and number.']
    state.mode = 'interface'
    state.selectedPort = selected
    return []
  }
  if (state.mode === 'interface' && state.selectedPort) {
    const port = state.selectedPort
    if (text === 'shutdown' || text === 'no shutdown' || text === 'no shut') {
      state.ports[port].up = text !== 'shutdown'
      return []
    }
    if (text === 'no ip address') {
      state.ports[port].address = null
      return []
    }
    if (lower.length === 4 && text.startsWith('ip address ')) {
      const address = parseAddress(lower[2], lower[3])
      return address ? setAddress(state, port, address) : ['% Invalid IP address or mask.']
    }
    if (text === 'ip nat inside' || text === 'ip nat outside') {
      state.ports[port].role = text === 'ip nat inside' ? 'inside' : 'outside'
      return []
    }
    if (text === 'no ip nat inside' || text === 'no ip nat outside') {
      state.ports[port].role = null
      return []
    }
    return [UNSUPPORTED]
  }

  const remove = lower[0] === 'no'
  const config = remove ? lower.slice(1) : lower
  if (config[0] === 'ip' && config[1] === 'route' && config.length === 5) {
    if (state.mode !== 'config') return [WRONG_MODE]
    const destination = parseAddress(config[2], config[3])
    return destination ? routeChange(state, destination, config[4], remove) : ['% Inconsistent address and mask.']
  }
  if (config[0] === 'access-list' && /^([1-9]\d?)$/.test(config[1] ?? '')) {
    if (state.mode !== 'config') return [WRONG_MODE]
    const name = config[1]
    if (remove && config.length === 2) {
      delete state.acl[name]
      return []
    }
    if (!remove && config[2] === 'permit') {
      const any = config.length === 4 && config[3] === 'any'
      const host = config.length === 5 && config[3] === 'host'
      const source = any ? { ip: '0.0.0.0', prefix: 0 } :
        host ? parseAddress(config[4], '0.0.0.0', true) :
          config.length === 5 ? parseAddress(config[3], config[4], true) : null
      if (!source) return ['% Invalid ACL source or wildcard mask.']
      const sequence = (state.acl[name]?.at(-1)?.sequence ?? 0) + 10
      aclChange(state, name, sequence, source)
      return []
    }
  }
  const nat = config.join(' ').match(/^ip nat inside source list ([1-9]\d?) interface (\S+) overload$/)
  if (nat) {
    if (state.mode !== 'config') return [WRONG_MODE]
    const port = portId(state, nat[2])
    if (!port) return ['% Invalid interface type and number.']
    setInterfaceNat(state, port, nat[1], remove)
    return []
  }
  return [UNSUPPORTED]
}

import {
  type Command, WRONG_MODE, UNSUPPORTED,
  aclChange, maskAddress, parseAddress, routeChange, routeConfig, routeDisplay, setAddress, setInterfaceNat,
} from './configuration'
import { pingLines, traceLines } from './diagnostics'
import { type LabState, PORTS, VENDOR_PORTS, formatCidr, network, portId, routeIsActive, wildcard } from './model'

const IFACES = VENDOR_PORTS.huawei

function basicAcl(name: string): boolean {
  return /^2\d{3}$/.test(name)
}

function aclDisplay(state: LabState, name: string): string[] {
  const rules = state.acl[name]
  if (!rules) return [`Error: ACL ${name} does not exist.`]
  return [
    `Basic ACL ${name}, ${rules.length} rule(s)`,
    ...rules.map((rule) => ` rule ${rule.sequence} permit source ${rule.source.ip} ${wildcard(rule.source.prefix)}`),
  ]
}

function interfaceConfig(state: LabState, port: 'wan' | 'lan'): string[] {
  const config = state.ports[port]
  return [
    `interface ${IFACES[port]}`,
    ...(config.address ? [` ip address ${maskAddress(config.address)}`] : []),
    ...(config.up ? [] : [' shutdown']),
    ...state.nat.filter((rule) => rule.port === port).map((rule) => ` nat outbound ${rule.acl}`),
  ]
}

function display(state: LabState, input: Command): string[] {
  const { text, lower } = input
  if (text === 'display ip interface brief') {
    return ['Interface                       IP Address/Mask      Physical    Protocol', ...PORTS.map((port) => {
      const config = state.ports[port]
      const address = config.address ? formatCidr(config.address) : 'unassigned'
      return `${IFACES[port].padEnd(32)}${address.padEnd(21)}${(config.up ? 'up' : '*down').padEnd(12)}${config.up ? 'up' : 'down'}`
    })]
  }
  if (text === 'display ip routing-table') {
    const connected = PORTS.flatMap((port) => {
      const config = state.ports[port]
      return config.up && config.address ? [`${formatCidr(network(config.address)).padEnd(21)}Direct  ${IFACES[port]}`] : []
    })
    return [
      'Destination/Mask     Proto   Next hop / Interface',
      ...connected,
      ...state.routes.filter((route) => routeIsActive(state, route)).map((route) => `Static  ${routeDisplay(route)}`),
    ]
  }
  if (text === 'display nat outbound') {
    return ['Interface                       ACL       Type',
      ...state.nat.map((rule) => `${IFACES[rule.port].padEnd(32)}${(rule.acl ?? '').padEnd(10)}Easy IP`)]
  }
  if (lower.length === 3 && lower[1] === 'acl' && basicAcl(lower[2])) {
    return aclDisplay(state, lower[2])
  }
  if (text === 'display this' && state.mode === 'interface' && state.selectedPort) {
    return [...interfaceConfig(state, state.selectedPort), 'return']
  }
  if (text === 'display this' && state.mode === 'acl' && state.selectedAcl) {
    return [...aclDisplay(state, state.selectedAcl), 'return']
  }
  if (text === 'display current-configuration') {
    return [
      '#',
      'sysname Huawei',
      ...PORTS.flatMap((port) => ['#', ...interfaceConfig(state, port)]),
      ...Object.entries(state.acl).flatMap(([name, rules]) => [
        '#', `acl number ${name}`,
        ...rules.map((rule) => ` rule ${rule.sequence} permit source ${rule.source.ip} ${wildcard(rule.source.prefix)}`),
      ]),
      ...state.routes.map((route) => `ip route-static ${routeConfig(route)}`),
      'return',
    ]
  }
  return [UNSUPPORTED]
}

export function huaweiPrompt(state: LabState): string {
  if (state.mode === 'interface' && state.selectedPort) return `[Huawei-${IFACES[state.selectedPort]}]`
  if (state.mode === 'acl') return `[Huawei-acl-basic-${state.selectedAcl}]`
  return state.mode === 'config' ? '[Huawei]' : '<Huawei>'
}

export function runHuawei(state: LabState, input: Command): string[] {
  const { lower, text } = input
  if (text === 'system-view') {
    if (state.mode !== 'exec') return [WRONG_MODE]
    state.mode = 'config'
    return ['Enter system view, return user view with Ctrl+Z.']
  }
  if (text === 'return' || text === 'quit') {
    const nested = state.mode === 'interface' || state.mode === 'acl'
    state.mode = nested && text === 'quit' ? 'config' : 'exec'
    state.selectedPort = null
    state.selectedAcl = null
    return []
  }
  if (text === '?') {
    return ['system-view · display ip interface brief · display ip routing-table · display nat outbound · display acl · ping · tracert · quit']
  }
  if (lower[0] === 'display') {
    return display(state, input)
  }
  if (lower.length === 2 && lower[0] === 'ping') {
    return pingLines(state, lower[1])
  }
  if (lower.length === 2 && lower[0] === 'tracert') {
    return traceLines(state, lower[1])
  }
  if (lower[0] === 'interface' && [2, 3].includes(lower.length)) {
    if (state.mode !== 'config') return [WRONG_MODE]
    const selected = portId(state, lower.slice(1).join(''))
    if (!selected) return ['Error: The interface does not exist.']
    state.mode = 'interface'
    state.selectedPort = selected
    return []
  }
  const acl = text.match(/^acl (?:number )?(2\d{3})$/)
  if (acl) {
    if (state.mode !== 'config') return [WRONG_MODE]
    state.mode = 'acl'
    state.selectedAcl = acl[1]
    state.acl[acl[1]] ??= []
    return []
  }
  if (state.mode === 'acl' && state.selectedAcl) {
    const name = state.selectedAcl
    const permit = text.match(/^rule (\d{1,5}) permit source (\S+) (\S+)$/)
    if (permit) {
      const source = parseAddress(permit[2], permit[3], true)
      if (!source) return ['Error: Invalid ACL source or wildcard mask.']
      aclChange(state, name, Number(permit[1]), source)
      return []
    }
    const remove = text.match(/^undo rule (\d{1,5})$/)
    if (remove) {
      state.acl[name] = state.acl[name].filter((rule) => rule.sequence !== Number(remove[1]))
      return []
    }
    return [UNSUPPORTED]
  }
  const remove = lower[0] === 'undo'
  const config = remove ? lower.slice(1) : lower
  if (config.length === 5 && config[0] === 'ip' && config[1] === 'route-static') {
    if (state.mode !== 'config') return [WRONG_MODE]
    const destination = parseAddress(config[2], config[3])
    return destination ? routeChange(state, destination, config[4], remove) : ['Error: Invalid destination address or mask.']
  }
  if (state.mode === 'interface' && state.selectedPort) {
    const port = state.selectedPort
    if (text === 'shutdown' || text === 'undo shutdown') {
      state.ports[port].up = remove
      return []
    }
    if (text === 'undo ip address') {
      state.ports[port].address = null
      return []
    }
    if (config.length === 4 && config[0] === 'ip' && config[1] === 'address' && !remove) {
      const address = parseAddress(config[2], config[3])
      return address ? setAddress(state, port, address) : ['Error: Invalid IP address or mask.']
    }
    if (config.length === 3 && config[0] === 'nat' && config[1] === 'outbound' && basicAcl(config[2])) {
      setInterfaceNat(state, port, config[2], remove)
      return []
    }
  }
  return [UNSUPPORTED]
}

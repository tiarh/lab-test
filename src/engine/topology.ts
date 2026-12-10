import { LAB_ADDRESSES, VENDOR_PORTS, formatCidr, type LabState, type PortId } from './model'

export type TopologyNodeId = 'a' | 'b' | 'router' | 'isp' | 'dns' | 'web'

export interface TopologyNode {
  id: TopologyNodeId
  label: string
  addresses: string[]
}

export interface TopologyLink {
  id: string
  from: TopologyNodeId
  to: TopologyNodeId
  routerInterface?: string
  routerAddress?: string
  admin: 'enabled' | 'disabled' | 'unknown'
  oper: 'up' | 'down' | 'unknown'
}

interface Topology {
  nodes: TopologyNode[]
  links: TopologyLink[]
}

function routerLink(state: LabState, from: TopologyNodeId, to: TopologyNodeId, port: PortId): TopologyLink {
  const { up, address } = state.ports[port]
  // The pilot has fixed, connected wires and models one shared LAN interface.
  // A managed leg loses carrier only when its router interface is disabled.
  return {
    id: `${from}-${to}`,
    from,
    to,
    routerInterface: VENDOR_PORTS[state.vendor][port],
    routerAddress: address ? formatCidr(address) : undefined,
    admin: up ? 'enabled' : 'disabled',
    oper: up ? 'up' : 'down',
  }
}

function providerLink(to: 'dns' | 'web'): TopologyLink {
  // Remote carrier and administration are not observable from the lab.
  return { id: `isp-${to}`, from: 'isp', to, admin: 'unknown', oper: 'unknown' }
}

export function deriveTopology(state: LabState): Topology {
  const routerAddresses = [state.ports.lan.address, state.ports.wan.address]
    .flatMap((address) => address ? [formatCidr(address)] : [])
  return {
    nodes: [
      { id: 'a', label: 'PC A', addresses: [`${LAB_ADDRESSES.clientA}/${LAB_ADDRESSES.lanPrefix}`] },
      { id: 'b', label: 'PC B', addresses: [`${LAB_ADDRESSES.clientB}/${LAB_ADDRESSES.lanPrefix}`] },
      { id: 'router', label: 'Router CPE', addresses: routerAddresses },
      { id: 'isp', label: 'Gateway ISP', addresses: [`${LAB_ADDRESSES.gateway}/${LAB_ADDRESSES.wanPrefix}`] },
      { id: 'dns', label: 'Resolver DNS', addresses: [LAB_ADDRESSES.dns] },
      { id: 'web', label: 'Layanan web', addresses: [LAB_ADDRESSES.web] },
    ],
    links: [
      routerLink(state, 'a', 'router', 'lan'),
      routerLink(state, 'b', 'router', 'lan'),
      routerLink(state, 'router', 'isp', 'wan'),
      providerLink('dns'),
      providerLink('web'),
    ],
  }
}

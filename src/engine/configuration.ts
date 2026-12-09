import {
  type Cidr, type LabState, type PortId,
  type StaticRoute, formatCidr, ipv4, netmask, network, prefixLength, sameNetwork,
} from './model'

export const UNSUPPORTED = 'Perintah atau opsi belum tersedia pada simulator ini. Buka referensi CLI untuk profil yang dipilih.'
export const WRONG_MODE = 'Perintah tidak tersedia dalam mode ini. Buka mode konfigurasi yang sesuai.'

export interface Command {
  words: string[]
  lower: string[]
  text: string
}

export interface CommandResult {
  state: LabState
  lines: string[]
}

export function command(text: string): Command {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const lower = words.map((part) => part.toLowerCase())
  return { words, lower, text: lower.join(' ') }
}

export function parseAddress(ip: string, mask: string, useWildcard = false): Cidr | null {
  const prefix = prefixLength(mask, useWildcard)
  return ipv4(ip) !== null && prefix !== null ? { ip, prefix } : null
}

export function setAddress(state: LabState, port: PortId, address: Cidr): string[] {
  state.ports[port].address = address
  return []
}

export function routeChange(state: LabState, destination: Cidr, gateway: string, remove = false): string[] {
  if (ipv4(gateway) === null) {
    return ['Alamat gateway IPv4 tidak valid.']
  }
  const index = state.routes.findIndex((entry) => sameNetwork(entry.destination, destination) && entry.gateway === gateway)
  if (remove) {
    if (index < 0) {
      return ['Rute tidak ditemukan.']
    }
    state.routes.splice(index, 1)
    return []
  }
  if (index < 0) {
    state.routes.push({ destination: network(destination), gateway })
  }
  return []
}

export function routeDisplay(route: StaticRoute): string {
  return `${formatCidr(route.destination)} via ${route.gateway}`
}

export function routeConfig(route: StaticRoute): string {
  return `${route.destination.ip} ${netmask(route.destination.prefix)} ${route.gateway}`
}

export function aclChange(state: LabState, name: string, sequence: number, source: Cidr) {
  state.acl[name] = [
    ...(state.acl[name] ?? []).filter((rule) => rule.sequence !== sequence),
    { sequence, source: network(source) },
  ].sort((a, b) => a.sequence - b.sequence)
}

export function setInterfaceNat(state: LabState, port: PortId, acl: string, remove = false) {
  state.nat = state.nat.filter((entry) => entry.port !== port || entry.acl !== acl)
  if (!remove) {
    state.nat.push({ port, acl, source: null })
  }
}

export function maskAddress(cidr: Cidr) {
  return `${cidr.ip} ${netmask(cidr.prefix)}`
}

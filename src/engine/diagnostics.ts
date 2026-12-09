import { command, type CommandResult } from './configuration'
import { type ClientId, type LabState, DIAGNOSIS_ONLY, LAB_ADDRESSES, ipv4, pingDestination, probe, validWanRoute } from './model'

export function pingLines(state: LabState, destination: string, client?: ClientId, count = 1): string[] {
  if (destination !== LAB_ADDRESSES.domain && ipv4(destination) === null) {
    return ['Gunakan alamat IPv4 atau nama host yang terdaftar di skenario.']
  }
  const target = destination === LAB_ADDRESSES.domain ? LAB_ADDRESSES.web : destination
  if (client && destination === LAB_ADDRESSES.domain) {
    const dns = probe(state, 'client-dns', client)
    if (!dns.ok) {
      return [`DNS: ${dns.detail}`]
    }
  }
  const result = pingDestination(state, target, client)
  if (client) {
    return result.ok
      ? [`Reply from ${target}: bytes=32`, 'Sent = 1, Received = 1, Lost = 0']
      : [`Ping ${target}: Request timed out.`, 'Sent = 1, Received = 0, Lost = 1']
  }
  switch (state.vendor) {
    case 'mikrotik':
      return [
        'SEQ  HOST               STATUS',
        ...Array.from({ length: count }, (_, index) => `${index}    ${target.padEnd(19)}${result.ok ? 'reply' : 'timeout'}`),
        `sent=${count} received=${result.ok ? count : 0} packet-loss=${result.ok ? 0 : 100}%`,
      ]
    case 'cisco':
      return [`Sending 1 ICMP Echo to ${target}`, result.ok ? '!' : '.', `Success rate is ${result.ok ? '100 percent (1/1)' : '0 percent (0/1)'}`]
    case 'huawei':
      return [`PING ${target}`, result.ok ? `Reply from ${target}` : 'Request time out',
        `1 packet(s) transmitted, ${result.ok ? 1 : 0} packet(s) received`]
  }
}

export function traceLines(state: LabState, destination: string, client?: ClientId): string[] {
  if (ipv4(destination) === null) {
    return ['Traceroute membutuhkan alamat IPv4 pada lab.']
  }
  const hops = [`Tracing route to ${destination}`]
  if (client) {
    if (!probe(state, 'gateway', client).ok) {
      return [...hops, '1  *']
    }
    hops.push(`1  ${LAB_ADDRESSES.lan}`)
    if (destination === LAB_ADDRESSES.lan) {
      return hops
    }
  }
  if (destination === LAB_ADDRESSES.gateway) {
    const wan = pingDestination(state, destination, client)
    return [...hops, `${hops.length}  ${wan.ok ? destination : '*'}`]
  }
  const knownUpstream = destination === LAB_ADDRESSES.web || destination === LAB_ADDRESSES.dns
  if (knownUpstream && validWanRoute(state, destination) && pingDestination(state, LAB_ADDRESSES.gateway, client).ok) {
    hops.push(`${hops.length}  ${LAB_ADDRESSES.gateway}`)
  }
  const result = pingDestination(state, destination, client)
  return [...hops, `${hops.length}  ${result.ok ? destination : '*'}`]
}

export function executeClientCommand(state: LabState, input: string, client: ClientId = 'a'): CommandResult {
  const { lower, text } = command(input)
  const ip = client === 'a' ? LAB_ADDRESSES.clientA : LAB_ADDRESSES.clientB
  if (lower.length === 0) {
    return { state, lines: [] }
  }
  if (text === '?' || text === 'help') {
    return { state, lines: ['ipconfig · ping <ip> · tracert <ip> · nslookup <host> · curl <host> · dns <ip>'] }
  }
  if (text === 'ipconfig') {
    return { state, lines: [`IPv4: ${ip}/24`, `Gateway: ${LAB_ADDRESSES.lan}`, `DNS: ${state.clientDns[client]}`] }
  }
  if (lower.length !== 2) {
    return { state, lines: ['Perintah PC tidak dikenal. Ketik help untuk bantuan.'] }
  }
  const [action, target] = lower
  if (action === 'dns') {
    if (ipv4(target) === null) {
      return { state, lines: ['Alamat IPv4 resolver tidak valid.'] }
    }
    if (state.scenario === 'upstream' && target !== state.clientDns[client]) {
      return { state, lines: [DIAGNOSIS_ONLY] }
    }
    return { state: { ...state, clientDns: { ...state.clientDns, [client]: target } }, lines: [`DNS PC ${client.toUpperCase()}: ${target}`] }
  }
  if (action === 'ping') {
    return { state, lines: pingLines(state, target, client) }
  }
  if (action === 'tracert' || action === 'traceroute') {
    return { state, lines: traceLines(state, target, client) }
  }
  if (action === 'nslookup' || action === 'curl') {
    const host = target.replace(/^https?:\/\//, '').replace(/\/$/, '')
    if (host !== LAB_ADDRESSES.domain) {
      return { state, lines: ['Nama host tidak tersedia pada topologi lab.'] }
    }
    const result = probe(state, action === 'nslookup' ? 'client-dns' : 'client-web', client)
    return { state, lines: [result.detail] }
  }
  return { state, lines: ['Perintah PC tidak dikenal. Ketik help untuk bantuan.'] }
}

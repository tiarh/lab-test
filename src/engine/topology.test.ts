import { describe, expect, it } from 'vitest'
import { createLab, executeCommand, getStatus, LAB_ADDRESSES, VENDOR_PORTS, type LabState, type Vendor } from './index'
import { deriveTopology } from './topology'

function wanLink(state: LabState) {
  return deriveTopology(state).links.find(({ id }) => id === 'router-isp')
}

function run(state: LabState, commands: string[]) {
  return commands.reduce((current, command) => executeCommand(current, command).state, state)
}

const portCommands: { vendor: Vendor; shutdown: string[]; enable: string }[] = [
  { vendor: 'mikrotik', shutdown: ['/interface disable ether1'], enable: '/interface enable ether1' },
  {
    vendor: 'cisco',
    shutdown: ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'shutdown'],
    enable: 'no shutdown',
  },
  {
    vendor: 'huawei',
    shutdown: ['system-view', 'interface GigabitEthernet0/0/0', 'shutdown'],
    enable: 'undo shutdown',
  },
]

describe('derived pilot topology', () => {
  it('represents both PCs, distinct services and fixed links with the current addresses', () => {
    const state = createLab('mikrotik', 'nat')
    const { nodes, links } = deriveTopology(state)
    expect(nodes.map(({ id, addresses }) => [id, addresses])).toEqual([
      ['a', ['192.168.10.10/24']],
      ['b', ['192.168.10.20/24']],
      ['router', ['192.168.10.1/24', '203.0.113.2/30']],
      ['isp', ['203.0.113.1/30']],
      ['dns', [LAB_ADDRESSES.dns]],
      ['web', [LAB_ADDRESSES.web]],
    ])
    expect(links.map(({ id, from, to }) => [id, from, to])).toEqual([
      ['a-router', 'a', 'router'],
      ['b-router', 'b', 'router'],
      ['router-isp', 'router', 'isp'],
      ['isp-dns', 'isp', 'dns'],
      ['isp-web', 'isp', 'web'],
    ])
  })

  it.each(portCommands)('tracks interface names and WAN shutdown for $vendor', ({ vendor, shutdown, enable }) => {
    const state = createLab(vendor, 'nat')
    expect(wanLink(state)).toMatchObject({
      routerInterface: VENDOR_PORTS[vendor].wan,
      routerAddress: '203.0.113.2/30',
      admin: 'enabled',
      oper: 'up',
    })
    const stopped = run(state, shutdown)
    expect(wanLink(stopped)).toMatchObject({ admin: 'disabled', oper: 'down' })
    const landward = deriveTopology(stopped).links.filter(({ to }) => to === 'router')
    expect(landward).toHaveLength(2)
    for (const link of landward) {
      expect(link).toMatchObject({
        routerInterface: VENDOR_PORTS[vendor].lan,
        routerAddress: '192.168.10.1/24',
        admin: 'enabled',
        oper: 'up',
      })
    }
    expect(wanLink(executeCommand(stopped, enable).state)).toMatchObject({ admin: 'enabled', oper: 'up' })
  })

  it.each([
    { description: 'missing', address: null, displayed: undefined },
    { description: 'unreachable', address: { ip: '192.0.2.10', prefix: 24 }, displayed: '192.0.2.10/24' },
  ])('keeps the WAN link up with a $description IPv4 assignment', ({ address, displayed }) => {
    const state = createLab('mikrotik', 'nat')
    state.ports.wan.address = address
    expect(getStatus(state).wan).toBe(false)
    expect(wanLink(state)).toMatchObject({ admin: 'enabled', oper: 'up', routerAddress: displayed })
    expect(deriveTopology(state).nodes.find(({ id }) => id === 'router')?.addresses)
      .toEqual(displayed ? ['192.168.10.1/24', displayed] : ['192.168.10.1/24'])
  })

  it('keeps upstream provider state hidden while preserving the connected WAN leg', () => {
    const state = createLab('mikrotik', 'upstream')
    const topology = deriveTopology(state)
    expect(state.upstream).toBe(false)
    expect(wanLink(state)).toMatchObject({ admin: 'enabled', oper: 'up' })
    const provider = topology.links.filter(({ from }) => from === 'isp')
    expect(provider).toEqual([
      { id: 'isp-dns', from: 'isp', to: 'dns', admin: 'unknown', oper: 'unknown' },
      { id: 'isp-web', from: 'isp', to: 'web', admin: 'unknown', oper: 'unknown' },
    ])
    expect(deriveTopology({ ...state, upstream: true })).toEqual(topology)
  })
})

import { describe, expect, it } from 'vitest';
import { createLab, type NatChange } from './engine';
import { createWorkerSession, handleWorkerRequest } from './worker-protocol';

describe('worker revision gate', () => {
  it('starts at -1 and accepts the first expected revision', () => {
    const session = createWorkerSession();
    expect(session.lastRevision).toBe(-1);
    const state = createLab('mikrotik', 'nat');
    const response = handleWorkerRequest(session, {
      kind: 'command', id: 1, state, input: '/interface print', source: 'router', expectedRevision: 0,
    });
    expect(response.accepted).toBe(true);
    expect(response.state).toBe(state);
    expect(session.lastRevision).toBe(0);
  });

  it('rejects a stale expected revision with the original state', () => {
    const session = createWorkerSession();
    session.lastRevision = 2;
    const state = createLab('mikrotik', 'nat');
    const response = handleWorkerRequest(session, {
      kind: 'configure', id: 2, state, expectedRevision: 1,
      change: { action: 'add', port: 'wan', source: null },
    });
    expect(response.accepted).toBe(false);
    expect(response.code).toBe('stale');
    expect(response.state).toBe(state);
    expect(response.lines.join(' ')).toContain('Sesi');
    expect(session.lastRevision).toBe(2);
  });
});

describe('worker command routing', () => {
  it('routes router commands through the CLI adapter', () => {
    const session = createWorkerSession();
    const state = createLab('mikrotik', 'provision');
    const response = handleWorkerRequest(session, {
      kind: 'command', id: 3, state, source: 'router', expectedRevision: 0,
      input: '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
    });
    expect(response.accepted).toBe(true);
    expect(response.changed).toBe(true);
    expect(response.state.nat).toHaveLength(1);
    expect(session.lastRevision).toBe(1);
  });

  it('routes client commands through the client adapter', () => {
    const session = createWorkerSession();
    const state = createLab('mikrotik', 'dns');
    const response = handleWorkerRequest(session, {
      kind: 'command', id: 4, state, source: 'client', client: 'b', expectedRevision: 0,
      input: 'dns 198.51.100.53',
    });
    expect(response.accepted).toBe(true);
    expect(response.changed).toBe(true);
    expect(response.state.clientDns.b).toBe('198.51.100.53');
    expect(response.state.clientDns.a).toBe(state.clientDns.a);
    expect(session.lastRevision).toBe(1);
  });

  it('does not advance the revision for a no-op command', () => {
    const session = createWorkerSession();
    const state = createLab('mikrotik', 'nat');
    const response = handleWorkerRequest(session, {
      kind: 'command', id: 5, state, source: 'router', expectedRevision: 0, input: '/interface print',
    });
    expect(response.accepted).toBe(true);
    expect(response.changed).toBe(false);
    expect(session.lastRevision).toBe(0);
  });
});

describe('worker configure routing', () => {
  it('applies a NAT change atomically and advances the revision', () => {
    const session = createWorkerSession();
    const state = createLab('mikrotik', 'nat');
    const response = handleWorkerRequest(session, {
      kind: 'configure', id: 6, state, expectedRevision: 0,
      change: { action: 'set', index: 0, source: '192.168.10.0/24' },
    });
    expect(response.accepted).toBe(true);
    expect(response.changed).toBe(true);
    expect(response.state.nat[0].source).toEqual({ ip: '192.168.10.0', prefix: 24 });
    expect(state.nat[0].source).toEqual({ ip: '192.168.20.0', prefix: 24 });
    expect(session.lastRevision).toBe(1);
  });

  it('returns unsupported rejections with the original state', () => {
    const session = createWorkerSession();
    const cisco = createLab('cisco', 'nat');
    const unsupported = handleWorkerRequest(session, {
      kind: 'configure', id: 7, state: cisco, expectedRevision: 0,
      change: { action: 'add', port: 'wan', source: null },
    });
    expect(unsupported.accepted).toBe(false);
    expect(unsupported.code).toBe('unsupported');
    expect(unsupported.state).toBe(cisco);
    expect(session.lastRevision).toBe(-1);
  });

  it.each(['nat', 'upstream'] as const)('applies the same NAT operation on a %s ticket', (scenario) => {
    const session = createWorkerSession();
    const state = createLab('mikrotik', scenario);
    const response = handleWorkerRequest(session, {
      kind: 'configure', id: 8, state, expectedRevision: 0,
      change: { action: 'add', port: 'wan', source: null },
    });
    expect(response.accepted).toBe(true);
    expect(response.changed).toBe(true);
    expect(response.state.nat.at(-1)).toEqual({ port: 'wan', source: null, acl: null });
    expect(state.nat).toHaveLength(1);
    expect(session.lastRevision).toBe(1);
  });

  it('does not advance the revision for a no-op configure', () => {
    const session = createWorkerSession();
    const state = createLab('mikrotik', 'nat');
    const response = handleWorkerRequest(session, {
      kind: 'configure', id: 9, state, expectedRevision: 0,
      change: { action: 'set', index: 0 },
    });
    expect(response.accepted).toBe(true);
    expect(response.changed).toBe(false);
    expect(session.lastRevision).toBe(0);
  });

  it('returns a failed response with the original state on exceptions', () => {
    const session = createWorkerSession();
    const state = createLab('mikrotik', 'nat');
    const throwing = {
      action: 'add',
      get port(): never { throw new Error('boom'); },
      source: null,
    } as unknown as NatChange;
    const response = handleWorkerRequest(session, {
      kind: 'configure', id: 10, state, expectedRevision: 0, change: throwing,
    });
    expect(response.accepted).toBe(false);
    expect(response.code).toBe('failed');
    expect(response.state).toBe(state);
    expect(session.lastRevision).toBe(-1);
  });
});

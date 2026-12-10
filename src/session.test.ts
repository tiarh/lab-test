import { describe, expect, it } from 'vitest';
import { configurationKey, createLab, probeOutput, type LabState } from './engine';
import {
  commitGuiChange, makeAttempt, normalizeAttempt, recordUnnecessaryChange, undoGuiChange,
  type Attempt,
} from './session';

function repairedNat(state: LabState): LabState {
  return {
    ...state,
    nat: [{ port: 'wan', source: { ip: '192.168.10.0', prefix: 24 }, acl: null }],
  };
}

describe('attempt normalization', () => {
  it('loads an old alpha attempt that has no checkpoints', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const legacy: Record<string, unknown> = { ...attempt, version: 1 };
    delete legacy.checkpoints;
    const loaded = normalizeAttempt(legacy);
    expect(loaded).toBeDefined();
    expect(loaded?.checkpoints).toEqual([]);
    expect(loaded?.state).toEqual(attempt.state);
  });

  it('migrates old probe evidence and automatic CLI output without losing progress', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const original = commitGuiChange(attempt, repairedNat(attempt.state), 'Aturan ditambahkan');
    const diagnosis = 'Trafik PC keluar tanpa translasi sumber yang sesuai. ISP tidak memiliki rute balik.';
    const legacy = {
      ...original,
      version: 1,
      evidence: [{ id: 'client-internet', origin: 'a', revision: 0, ok: false, detail: diagnosis }],
      clientLog: ['PC-A> curl status.lab.test', diagnosis],
      commands: ['PC-A> curl status.lab.test'],
      notes: 'Dua PC terdampak.',
      completed: true,
    };
    const loaded = normalizeAttempt(legacy);
    expect(loaded).toMatchObject({
      version: 2, key: attempt.key, state: original.state, revision: original.revision,
      checkpoints: original.checkpoints, commands: legacy.commands, notes: legacy.notes, completed: true,
      evidence: [{ id: 'client-internet', origin: 'a', revision: 0, status: 'failed', rawOutput: probeOutput('client-internet', 'failed') }],
    });
    expect(loaded?.clientLog[0]).toBe(legacy.commands[0]);
    expect(loaded?.clientLog[1]).not.toContain(diagnosis);
    expect(JSON.stringify(loaded)).not.toContain(diagnosis);
    expect(normalizeAttempt(loaded)).toEqual(loaded);
  });

  it('drops malformed checkpoints instead of rejecting the attempt', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const committed = commitGuiChange(attempt, repairedNat(attempt.state), 'Perbaiki NAT');
    const raw = {
      ...committed,
      checkpoints: [
        committed.checkpoints?.[0],
        null,
        { id: 'rusak', revision: 0, state: { vendor: 'mikrotik' }, label: 'Rusak', appliedKey: 'x' },
        { id: 'tanpa-negara', revision: '0', state: createLab('mikrotik', 'nat'), label: 'Rusak', appliedKey: 'x' },
      ],
    };
    const loaded = normalizeAttempt(raw);
    expect(loaded).toBeDefined();
    expect(loaded?.checkpoints).toHaveLength(1);
    expect(loaded?.checkpoints?.[0].label).toBe('Perbaiki NAT');
  });

  it('rejects an attempt whose state does not match its vendor and scenario', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const loaded = normalizeAttempt({ ...attempt, state: createLab('cisco', 'nat') });
    expect(loaded).toBeUndefined();
  });
});

describe('GUI checkpoints', () => {
  it('preserves upstream edit evidence after undo and serialization', () => {
    const attempt = makeAttempt('mikrotik', 'upstream');
    const edited = commitGuiChange(attempt, { ...attempt.state, nat: [] }, 'Hapus aturan NAT');
    const undone = undoGuiChange(edited);
    expect(undone.ok).toBe(true);
    const normalized = normalizeAttempt(JSON.parse(JSON.stringify(undone.attempt)));
    expect(normalized?.state).toEqual(attempt.state);
    expect(normalized?.unnecessaryChanges).toEqual(['Hapus aturan NAT']);
    expect(recordUnnecessaryChange(normalized!, 'CLI: tambah rute').unnecessaryChanges)
      .toEqual(['Hapus aturan NAT', 'CLI: tambah rute']);
    const normal = makeAttempt('mikrotik', 'nat');
    expect(recordUnnecessaryChange(normal, 'Perbaiki NAT')).toBe(normal);
  });

  it('captures the pre-edit state and applied key on commit', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const before = attempt.state;
    const next = repairedNat(before);
    const committed = commitGuiChange(attempt, next, 'Perbaiki NAT');
    expect(committed).not.toBe(attempt);
    expect(committed.revision).toBe(attempt.revision + 1);
    expect(committed.state).toBe(next);
    expect(committed.completed).toBe(false);
    expect(committed.checkpoints).toHaveLength(1);
    const checkpoint = committed.checkpoints?.[0];
    expect(checkpoint?.revision).toBe(attempt.revision);
    expect(checkpoint?.state).toEqual(before);
    expect(checkpoint?.appliedKey).toBe(configurationKey(next));
    expect(checkpoint?.label).toBe('Perbaiki NAT');
    expect(attempt.checkpoints).toEqual([]);
  });

  it('does not create a checkpoint for a no-op change', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const same = commitGuiChange(attempt, { ...attempt.state }, 'Tidak berubah');
    expect(same).toBe(attempt);
    expect(same.checkpoints).toEqual([]);
  });

  it('restores the latest checkpoint on undo and clears completion', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const before = structuredClone(attempt.state);
    const committed = commitGuiChange(attempt, repairedNat(attempt.state), 'Perbaiki NAT');
    const completed: Attempt = { ...committed, completed: true };
    const undone = undoGuiChange(completed);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.attempt.state).toEqual(before);
    expect(undone.attempt.revision).toBe(completed.revision + 1);
    expect(undone.attempt.checkpoints).toEqual([]);
    expect(undone.attempt.completed).toBe(false);
  });

  it('caps checkpoints at ten', () => {
    let attempt = makeAttempt('mikrotik', 'nat');
    for (let index = 0; index < 12; index++) {
      const next = {
        ...attempt.state,
        clientDns: { ...attempt.state.clientDns, a: `192.0.2.${index + 1}` },
      };
      attempt = commitGuiChange(attempt, next, `Ubah ${index}`);
    }
    expect(attempt.revision).toBe(12);
    expect(attempt.checkpoints).toHaveLength(10);
    expect(attempt.checkpoints?.at(-1)?.label).toBe('Ubah 11');
  });

  it('blocks undo after a later CLI edit without mutating the attempt', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const committed = commitGuiChange(attempt, repairedNat(attempt.state), 'Perbaiki NAT');
    const cliEdited: Attempt = {
      ...committed,
      state: { ...committed.state, clientDns: { ...committed.state.clientDns, b: '192.0.2.53' } },
    };
    const undone = undoGuiChange(cliEdited);
    expect(undone.ok).toBe(false);
    if (undone.ok) return;
    expect(undone.attempt).toBe(cliEdited);
    expect(undone.reason).toContain('CLI');
  });

  it('reports a reason when there is nothing to undo', () => {
    const attempt = makeAttempt('mikrotik', 'nat');
    const undone = undoGuiChange(attempt);
    expect(undone.ok).toBe(false);
    if (undone.ok) return;
    expect(undone.attempt).toBe(attempt);
    expect(undone.reason).toContain('Tidak ada');
  });
});

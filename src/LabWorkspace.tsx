import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowLeft, Check, ChevronDown, Download, RotateCcw, SlidersHorizontal, Terminal as TerminalIcon, X } from 'lucide-react';
import { probes, vendors, commandGuide, type Scenario } from './catalog';
import { getPrompt, grade, probe, type NatChange, type ProbeId } from './engine';
import { deriveTopology, type TopologyNodeId } from './engine/topology';
import { commitGuiChange, configurationChanged, recordUnnecessaryChange, undoGuiChange, type Attempt, type Evidence, type TrainingMode } from './session';
import type { CommandRequest, ConfigureRequest, WorkerResponse } from './worker-protocol';
import { ConfigurationPanel, type ConfigDevice } from './ConfigurationPanel';
import { TerminalPanel } from './TerminalPanel';
import { Topology } from './Topology';
import { AssessmentResult } from './AssessmentResult';

function originFor(id: ProbeId, client: 'a' | 'b'): Evidence['origin'] {
  return id === 'wan-gateway' || id === 'router-internet' ? 'router' : client;
}

function mergeEvidence(previous: Evidence[], entries: Evidence[]) {
  const merged = [...previous];
  for (const entry of entries) {
    const index = merged.findIndex((other) => other.id === entry.id && other.origin === entry.origin && other.revision === entry.revision);
    if (index >= 0) merged[index] = entry;
    else merged.push(entry);
  }
  return merged.slice(-80);
}

type Pending =
  | { kind: 'command'; id: number; source: 'router' | 'client'; input: string; prompt: string }
  | { kind: 'configure'; id: number; label: string };

type Props = {
  attempt: Attempt;
  scenario: Scenario;
  setAttempt: Dispatch<SetStateAction<Attempt | undefined>>;
  trainingMode: TrainingMode;
  onTrainingMode: (mode: TrainingMode) => void;
  onBack: () => void;
  onReset: () => void;
};

export function LabWorkspace({ attempt, scenario, setAttempt, trainingMode, onTrainingMode, onBack, onReset }: Props) {
  const [busy, setBusy] = useState(false);
  const [client, setClient] = useState<'a' | 'b'>('a');
  const [consoleDevice, setConsoleDevice] = useState<TopologyNodeId>('router');
  const [result, setResult] = useState<{ passed: boolean; detail: string; revision: number }>();
  const [askReset, setAskReset] = useState(false);
  const [hintCount, setHintCount] = useState(0);
  const [view, setView] = useState<'terminal' | 'config'>('terminal');
  const [configDevice, setConfigDevice] = useState<ConfigDevice>('router');
  const [configError, setConfigError] = useState<{ detail: string; code?: string }>();
  const [configSync, setConfigSync] = useState(0);
  const worker = useRef<Worker | null>(null);
  const terminalSlot = useRef<HTMLDivElement>(null);
  const pending = useRef<Pending | undefined>(undefined);
  const sequence = useRef(0);
  const topology = deriveTopology(attempt.state);
  const inspection = consoleDevice === 'router' || consoleDevice === 'a' || consoleDevice === 'b'
    ? undefined
    : topology.nodes.find((node) => node.id === consoleDevice);
  const vendor = vendors[attempt.vendor];
  const currentKey = attempt.key;

  useEffect(() => {
    const simulator = new Worker(new URL('./simulator.worker.ts', import.meta.url), { type: 'module' });
    worker.current = simulator;
    simulator.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      const request = pending.current;
      if (!request || request.id !== data.id) return;
      pending.current = undefined;
      setBusy(false);
      if (request.kind === 'configure') {
        if (!data.accepted) {
          setConfigError({ detail: data.detail ?? 'Perubahan tidak diterapkan.', code: data.code });
          return;
        }
        setConfigError(undefined);
        const entry = `[Konfigurasi] ${request.label}`;
        setAttempt((current) => {
          if (!current || current.key !== currentKey) return current;
          if (!configurationChanged(current.state, data.state)) return current;
          const next = commitGuiChange(current, data.state, request.label);
          return {
            ...next,
            routerLog: [...next.routerLog, entry],
            commands: [...next.commands, entry].slice(-200),
          };
        });
        setConfigSync((value) => value + 1);
        return;
      }
      setAttempt((current) => {
        if (!current || current.key !== currentKey) return current;
        const field = request.source === 'router' ? 'routerLog' : 'clientLog';
        const nextLog = [...current[field], `${request.prompt} ${request.input}`, ...data.lines];
        const commands = [...current.commands, `${request.prompt} ${request.input}`].slice(-200);
        if (!data.accepted) {
          return { ...current, [field]: nextLog, commands };
        }
        const changed = configurationChanged(current.state, data.state);
        const next = {
          ...current, state: data.state, [field]: nextLog, commands,
          revision: current.revision + Number(changed),
          completed: current.completed && !changed,
        };
        return changed ? recordUnnecessaryChange(next, `${request.prompt} ${request.input}`) : next;
      });
      if (data.accepted) setConfigError(undefined);
    };
    simulator.onerror = () => {
      pending.current = undefined;
      setBusy(false);
      setResult(undefined);
      setAttempt((current) => current?.key === currentKey
        ? { ...current, routerLog: [...current.routerLog, 'Terminal gagal. Buka ulang workspace untuk mencoba lagi.'] }
        : current);
    };
    return () => {
      pending.current = undefined;
      worker.current = null;
      simulator.terminate();
    };
  }, [currentKey, setAttempt]);

  function runCommand(source: 'router' | 'client', input: string) {
    if (!worker.current || pending.current) return;
    const id = ++sequence.current;
    pending.current = { kind: 'command', id, source, input, prompt: source === 'router' ? getPrompt(attempt.state) : `PC-${client.toUpperCase()}>` };
    setBusy(true);
    worker.current.postMessage({
      kind: 'command', id, source, client, input, state: attempt.state, expectedRevision: attempt.revision,
    } satisfies CommandRequest);
  }

  function selectConsole(node: TopologyNodeId) {
    setConsoleDevice(node);
    if (node === 'a' || node === 'b') setClient(node);
  }

  function openConsole(node: TopologyNodeId) {
    selectConsole(node);
    setView('terminal');
    requestAnimationFrame(() => terminalSlot.current?.focus());
  }

  function selectProbeClient(next: 'a' | 'b') {
    if (consoleDevice === 'a' || consoleDevice === 'b') selectConsole(next);
    else setClient(next);
  }

  function applyConfig(change: NatChange, label: string, baseRevision: number) {
    if (!worker.current || pending.current) return;
    const id = ++sequence.current;
    pending.current = { kind: 'configure', id, label };
    setBusy(true);
    setConfigError(undefined);
    worker.current.postMessage({
      kind: 'configure', id, state: attempt.state, expectedRevision: baseRevision, change,
    } satisfies ConfigureRequest);
  }

  function undoConfig() {
    const outcome = undoGuiChange(attempt);
    if (!outcome.ok) {
      setConfigError({ detail: outcome.reason });
      return;
    }
    setConfigError(undefined);
    const entry = '[Konfigurasi] Batalkan perubahan GUI';
    setAttempt({
      ...outcome.attempt,
      routerLog: [...outcome.attempt.routerLog, entry],
      commands: [...outcome.attempt.commands, entry].slice(-200),
    });
    setConfigSync((value) => value + 1);
  }

  function observe(ids: ProbeId[], from: 'a' | 'b') {
    return ids.map((id) => ({
      id, origin: originFor(id, from), revision: attempt.revision, ...probe(attempt.state, id, from),
    }));
  }

  function record(ids: ProbeId[]) {
    setAttempt({ ...attempt, evidence: mergeEvidence(attempt.evidence, observe(ids, client)) });
  }

  function assess() {
    const escalation = scenario.id === 'upstream';
    const next = escalation && attempt.notes.trim().length < 25
      ? { passed: false, detail: 'Tulis dampak dan bukti gangguan untuk handover ISP sebelum mengirim eskalasi.' }
      : grade(attempt.state, {
        evidence: attempt.evidence
          .filter((reading) => reading.revision === attempt.revision && reading.origin === 'router')
          .filter((reading) => reading.id === 'wan-gateway' ? reading.status === 'passed' : reading.status === 'failed')
          .map((reading) => reading.id),
      });
    setResult({ ...next, revision: attempt.revision });
    const ids = probes.map((item) => item.id);
    const evidence = !escalation && next.passed
      ? mergeEvidence(attempt.evidence, [...observe(ids, 'a'), ...observe(ids, 'b')])
      : attempt.evidence;
    setAttempt({ ...attempt, evidence, completed: next.passed });
  }

  function exportTicket() {
    const unnecessaryChanges = result?.revision === attempt.revision ? attempt.unnecessaryChanges ?? [] : [];
    const body = [
      `${scenario.code} • ${scenario.title}`, `Profil: ${vendor.name} ${vendor.os}`,
      `Status: ${attempt.completed ? 'Selesai' : 'Dalam penanganan'}`, '', 'Bukti pengujian',
      ...attempt.evidence.map((entry) => {
        const origin = entry.origin === 'router' ? 'Router' : `PC ${entry.origin.toUpperCase()}`;
        const snapshot = entry.revision === attempt.revision ? 'Terkini' : `Riwayat revisi ${entry.revision}`;
        return `${snapshot} · ${probes.find((item) => item.id === entry.id)?.label} · ${origin} · ${entry.status === 'passed' ? 'LULUS' : 'GAGAL'} · ${entry.rawOutput}`;
      }),
      ...(unnecessaryChanges.length ? ['', 'Perubahan tidak diperlukan', ...unnecessaryChanges] : []),
      '', 'Handover', attempt.notes.trim(), '', 'Riwayat perintah', ...attempt.commands,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${scenario.code.toLowerCase()}-handover.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="workbench">
      <div className="workspace-toolbar">
        <button className="text-button" type="button" onClick={onBack}><ArrowLeft size={17} /> Katalog lab</button>
        <div className="workspace-actions">
          {attempt.completed && <span className="success-label"><Check size={16} /> Selesai</span>}
          <button className="secondary-button" type="button" disabled={busy} onClick={() => setAskReset(!askReset)}><RotateCcw size={16} /> Reset lab</button>
        </div>
      </div>
      <header className="workspace-header">
        <h1>{scenario.title}</h1>
        <p className="ticket-meta"><span className="case-code">{scenario.code}</span> · {vendor.name} {vendor.os}</p>
      </header>
      {askReset && <div className="notice reset-notice" role="alert">
        <span>Reset akan mengembalikan konfigurasi dan catatan ke awal tiket.</span>
        <button type="button" className="secondary-button" onClick={() => setAskReset(false)}>Batal</button>
        <button type="button" className="primary-button" onClick={onReset}>Reset percobaan</button>
      </div>}
      <div className="workspace-grid">
        <div className="left-stack">
          <section className="panel ticket">
            <div className="panel-title"><h2>Tiket latihan</h2></div>
            <p>{scenario.brief}</p>
            <ul>{scenario.checks.map((check) => <li key={check}>{check}</li>)}</ul>
            <div className="training-modes client-select" role="group" aria-label="Mode latihan">
              <button type="button" aria-pressed={trainingMode === 'noc'} onClick={() => onTrainingMode('noc')}>Mode NOC</button>
              <button type="button" aria-pressed={trainingMode === 'learning'} onClick={() => onTrainingMode('learning')}>Mode belajar</button>
            </div>
            {trainingMode === 'learning' && (
              <details className="training-hints">
                <summary>Petunjuk bertahap <ChevronDown size={15} /></summary>
                {hintCount > 0 && <ol>{scenario.hints.slice(0, hintCount).map((hint) => <li key={hint}>{hint}</li>)}</ol>}
                {hintCount < scenario.hints.length ? (
                  <button type="button" className="text-button" onClick={() => setHintCount((count) => count + 1)}>
                    {hintCount === 0 ? 'Tampilkan petunjuk pertama' : 'Tampilkan petunjuk berikutnya'}
                  </button>
                ) : (
                  <div>{commandGuide(attempt.vendor).map((command) => <code key={command}>{command}</code>)}</div>
                )}
              </details>
            )}
          </section>
          <section className="panel topology-panel" aria-labelledby="topology-title">
            <div className="panel-title"><h2 id="topology-title">Topologi jaringan</h2></div>
            <Topology topology={topology} selected={view === 'terminal' ? consoleDevice : undefined} onSelect={openConsole} />
            <details className="addressing">
              <summary>Denah alamat <ChevronDown size={15} /></summary>
              <dl>
                <dt>PC A / B</dt><dd>192.168.10.10 / .20 · /24</dd>
                <dt>LAN · {vendor.lan}</dt><dd>192.168.10.1/24</dd>
                <dt>WAN · {vendor.wan}</dt><dd>203.0.113.2/30</dd>
                <dt>Gateway ISP</dt><dd>203.0.113.1</dd>
                <dt>Resolver / Web</dt><dd>198.51.100.53 / .80</dd>
              </dl>
            </details>
          </section>
          <div className="panel-switch" role="group" aria-label="Mode panel kerja">
            <button type="button" aria-pressed={view === 'terminal'} onClick={() => setView('terminal')}>
              <TerminalIcon size={16} /> Terminal
            </button>
            <button type="button" aria-pressed={view === 'config'} onClick={() => setView('config')}>
              <SlidersHorizontal size={16} /> Konfigurasi
            </button>
          </div>
          <div id="terminal-workspace" ref={terminalSlot} tabIndex={-1} role="group" aria-label="Area konsol"
            className="panel-slot" hidden={view !== 'terminal'}>
            <TerminalPanel routerLog={attempt.routerLog} clientLog={attempt.clientLog} prompt={getPrompt(attempt.state)}
              device={consoleDevice} inspection={inspection} busy={busy} active={view === 'terminal'}
              onDevice={selectConsole} onCommand={runCommand} />
          </div>
          <div className="panel-slot" hidden={view !== 'config'}>
            <ConfigurationPanel attempt={attempt} vendor={attempt.vendor} busy={busy} device={configDevice}
              onDevice={setConfigDevice} onApply={applyConfig} onUndo={undoConfig} onClose={() => setView('terminal')}
              error={configError} syncToken={configSync} />
          </div>
        </div>
        <aside className="right-stack">
          <section className="panel verification">
            <div className="panel-title"><h2>Verifikasi koneksi</h2></div>
            <div className="client-select" role="group" aria-label="Pilih PC pengujian">
              <button type="button" aria-pressed={client === 'a'} onClick={() => selectProbeClient('a')}>PC A</button>
              <button type="button" aria-pressed={client === 'b'} onClick={() => selectProbeClient('b')}>PC B</button>
            </div>
            <ul className="probe-list">
              {probes.map((item) => {
                const latest = attempt.evidence.find((reading) => reading.id === item.id
                  && reading.origin === originFor(item.id, client) && reading.revision === attempt.revision);
                return <li key={item.id}>
                  <div><b>{item.label}</b><small>{item.origin}</small></div>
                  {latest && <span className={latest.status === 'passed' ? 'probe-ok' : 'probe-fail'} aria-label={latest.status === 'passed' ? 'Lulus' : 'Gagal'}>{latest.status === 'passed' ? <Check size={15} /> : <X size={15} />}</span>}
                  <button type="button" disabled={busy} aria-label={`Uji ${item.label} · ${item.origin}`} onClick={() => record([item.id])}>Uji</button>
                  {latest && <small className="probe-detail">{latest.rawOutput}</small>}
                </li>;
              })}
            </ul>
            <button type="button" className="secondary-button full" disabled={busy} onClick={() => record(probes.map((item) => item.id))}>Jalankan semua probe</button>
          </section>
          <section className="panel handover">
            <div className="panel-title"><h2>Handover</h2><button type="button" title="Ekspor handover" aria-label="Ekspor handover" className="icon-button" onClick={exportTicket}><Download size={17} /></button></div>
            <textarea aria-label="Catatan handover" placeholder="Dampak, bukti, perubahan, tindak lanjut…" value={attempt.notes} maxLength={3000}
              onChange={(event) => {
                const notes = event.target.value;
                setAttempt((current) => current ? { ...current, notes } : current);
              }} />
            <button type="button" className="primary-button full" disabled={busy} onClick={assess}>Periksa penyelesaian</button>
            {result?.revision === attempt.revision && <AssessmentResult result={result} state={attempt.state} unnecessaryChanges={attempt.unnecessaryChanges ?? []} />}
          </section>
        </aside>
      </div>
    </div>
  );
}

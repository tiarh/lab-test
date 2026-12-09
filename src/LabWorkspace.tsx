import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Activity, ArrowLeft, Check, ChevronDown, Download, RotateCcw, TestTube2, X } from 'lucide-react';
import { probes, vendors, commandGuide, type Scenario } from './catalog';
import { getPrompt, getStatus, grade, probe, type ProbeId } from './engine';
import { configurationChanged, type Attempt, type Evidence } from './session';
import type { CommandRequest, CommandResponse } from './simulator.worker';
import { TerminalPanel } from './TerminalPanel';
import { Topology } from './Topology';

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

type Props = {
  attempt: Attempt;
  scenario: Scenario;
  setAttempt: Dispatch<SetStateAction<Attempt | undefined>>;
  onBack: () => void;
  onReset: () => void;
};

export function LabWorkspace({ attempt, scenario, setAttempt, onBack, onReset }: Props) {
  const [busy, setBusy] = useState(false);
  const [client, setClient] = useState<'a' | 'b'>('a');
  const [result, setResult] = useState<{ passed: boolean; detail: string; revision: number }>();
  const [askReset, setAskReset] = useState(false);
  const worker = useRef<Worker | null>(null);
  const pending = useRef<{ id: number; source: 'router' | 'client'; input: string; prompt: string } | undefined>(undefined);
  const sequence = useRef(0);
  const status = getStatus(attempt.state);
  const vendor = vendors[attempt.vendor];
  const currentKey = attempt.key;

  useEffect(() => {
    const simulator = new Worker(new URL('./simulator.worker.ts', import.meta.url), { type: 'module' });
    worker.current = simulator;
    simulator.onmessage = ({ data }: MessageEvent<CommandResponse>) => {
      const request = pending.current;
      if (!request || request.id !== data.id) return;
      pending.current = undefined;
      setBusy(false);
      setAttempt((current) => {
        if (!current || current.key !== currentKey) return current;
        const field = request.source === 'router' ? 'routerLog' : 'clientLog';
        const nextLog = [...current[field], `${request.prompt} ${request.input}`, ...data.lines];
        const changed = configurationChanged(current.state, data.state);
        return {
          ...current, state: data.state, [field]: nextLog,
          commands: [...current.commands, `${request.prompt} ${request.input}`].slice(-200),
          revision: current.revision + Number(changed),
          completed: current.completed && !changed,
        };
      });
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
    pending.current = { id, source, input, prompt: source === 'router' ? getPrompt(attempt.state) : `PC-${client.toUpperCase()}>` };
    setBusy(true);
    worker.current.postMessage({ id, source, client, input, state: attempt.state } satisfies CommandRequest);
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
        escalated: escalation,
        evidence: attempt.evidence
          .filter((reading) => reading.revision === attempt.revision && reading.origin === 'router')
          .filter((reading) => reading.id === 'wan-gateway' ? reading.ok : !reading.ok)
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
    const body = [
      `${scenario.code} • ${scenario.title}`, `Profil: ${vendor.name} ${vendor.os}`,
      `Status: ${attempt.completed ? 'Selesai' : 'Dalam penanganan'}`, '', 'Bukti pengujian',
      ...attempt.evidence.map((entry) => {
        const origin = entry.origin === 'router' ? 'Router' : `PC ${entry.origin.toUpperCase()}`;
        const snapshot = entry.revision === attempt.revision ? 'Terkini' : `Riwayat revisi ${entry.revision}`;
        return `${snapshot} · ${probes.find((item) => item.id === entry.id)?.label} · ${origin} · ${entry.ok ? 'LULUS' : 'GAGAL'} · ${entry.detail}`;
      }),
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
      <button className="text-button" type="button" onClick={onBack}><ArrowLeft size={17} /> Katalog lab</button>
      <div className="workspace-header">
        <div>
          <div className="eyebrow">{scenario.code} <span>•</span> {vendor.name} {vendor.os}</div>
          <h1>{scenario.title}</h1>
        </div>
        <div className="workspace-actions">
          {attempt.completed && <span className="success-label"><Check size={16} /> Selesai</span>}
          <button className="secondary-button" type="button" disabled={busy} onClick={() => setAskReset(!askReset)}><RotateCcw size={16} /> Reset lab</button>
        </div>
      </div>
      {askReset && <div className="notice reset-notice" role="alert">
        <span>Reset akan mengembalikan konfigurasi dan catatan ke awal tiket.</span>
        <button type="button" className="secondary-button" onClick={() => setAskReset(false)}>Batal</button>
        <button type="button" className="primary-button" onClick={onReset}>Reset percobaan</button>
      </div>}
      <div className="workspace-grid">
        <div className="left-stack">
          <section className="panel ticket">
            <div className="panel-title"><span className="small-glyph"><Activity size={18} /></span><h2>Tiket latihan</h2></div>
            <p>{scenario.brief}</p>
            <ul>{scenario.checks.map((check) => <li key={check}>{check}</li>)}</ul>
            <details>
              <summary>Petunjuk CLI <ChevronDown size={15} /></summary>
              <p>{scenario.lesson}</p>
              {commandGuide(attempt.vendor, scenario.id).map((command) => <code key={command}>{command}</code>)}
            </details>
          </section>
          <section className="panel topology-panel">
            <div className="panel-title"><h2>Topologi jaringan</h2><span className="muted tag">Simulasi</span></div>
            <Topology lan={status.lan} wan={status.wan} />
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
          <TerminalPanel routerLog={attempt.routerLog} clientLog={attempt.clientLog} prompt={getPrompt(attempt.state)} client={client} busy={busy} onCommand={runCommand} />
        </div>
        <aside className="right-stack">
          <section className="panel verification">
            <div className="panel-title"><span className="small-glyph"><TestTube2 size={18} /></span><h2>Verifikasi koneksi</h2></div>
            <div className="client-select" aria-label="Pilih PC pengujian">
              <button type="button" aria-pressed={client === 'a'} onClick={() => setClient('a')}>PC A</button>
              <button type="button" aria-pressed={client === 'b'} onClick={() => setClient('b')}>PC B</button>
            </div>
            <ul className="probe-list">
              {probes.map((item) => {
                const latest = attempt.evidence.find((reading) => reading.id === item.id
                  && reading.origin === originFor(item.id, client) && reading.revision === attempt.revision);
                return <li key={item.id}>
                  <div><b>{item.label}</b><small>{item.origin}</small></div>
                  {latest && <span className={latest.ok ? 'probe-ok' : 'probe-fail'} title={latest.detail} aria-label={latest.ok ? 'Lulus' : 'Gagal'}>{latest.ok ? <Check size={15} /> : <X size={15} />}</span>}
                  <button type="button" disabled={busy} aria-label={`Uji ${item.label} · ${item.origin}`} onClick={() => record([item.id])}>Uji</button>
                  {latest && <small className="probe-detail">{latest.detail}</small>}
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
            <button type="button" className="primary-button full" disabled={busy} onClick={assess}>{scenario.id === 'upstream' ? 'Nilai eskalasi' : 'Periksa penyelesaian'}</button>
            {result?.revision === attempt.revision && <p className={result.passed ? 'assessment passed' : 'assessment failed'} role="status">{result.detail}</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}

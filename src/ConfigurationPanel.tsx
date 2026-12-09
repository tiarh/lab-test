import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Monitor, Router } from 'lucide-react';
import {
  DIAGNOSIS_ONLY, LAB_ADDRESSES, PORTS, VENDOR_PORTS, formatCidr, isReadOnlyIncident,
  natCapability, previewNatChange, probe,
  type LabState, type NatChange, type PortId, type Vendor,
} from './engine';
import type { Attempt } from './session';

export type ConfigDevice = 'router' | 'a' | 'b';

type Props = {
  attempt: Attempt;
  vendor: Vendor;
  busy: boolean;
  device: ConfigDevice;
  onDevice: (device: ConfigDevice) => void;
  onApply: (change: NatChange, label: string, baseRevision: number) => void;
  onUndo: () => void;
  onClose: () => void;
  error?: { detail: string; code?: string };
  syncToken: number;
};

type Draft = {
  index: number;
  port: PortId;
  source: string;
  basePort: PortId;
  baseSource: string;
  baseRevision: number;
};

function sourceText(source: { ip: string; prefix: number } | null): string {
  return source ? formatCidr(source) : '';
}

function latestWanIndex(state: LabState): number {
  for (let index = state.nat.length - 1; index >= 0; index -= 1) {
    if (state.nat[index].port === 'wan') return index;
  }
  return state.nat.length - 1;
}

function makeDraft(attempt: Attempt): Draft {
  const index = latestWanIndex(attempt.state);
  const rule = attempt.state.nat[index];
  const port = rule?.port ?? 'wan';
  const source = rule ? sourceText(rule.source) : '';
  return { index, port, source, basePort: port, baseSource: source, baseRevision: attempt.revision };
}

function describeNatRule(rule: LabState['nat'][number] | undefined, vendor: Vendor): string {
  if (!rule) return 'Tidak ada aturan.';
  return `Sumber ${rule.source ? formatCidr(rule.source) : 'semua'} · keluar ${VENDOR_PORTS[vendor][rule.port]}`;
}

export function ConfigurationPanel({
  attempt, vendor, busy, device, onDevice, onApply, onUndo, onClose, error, syncToken,
}: Props) {
  const [draft, setDraft] = useState<Draft>(() => makeDraft(attempt));
  const [stale, setStale] = useState(false);
  const lastRevision = useRef(attempt.revision);
  const lastSyncToken = useRef(syncToken);

  useEffect(() => {
    if (syncToken !== lastSyncToken.current) {
      lastSyncToken.current = syncToken;
      lastRevision.current = attempt.revision;
      setDraft(makeDraft(attempt));
      setStale(false);
      return;
    }
    if (attempt.revision === lastRevision.current) return;
    lastRevision.current = attempt.revision;
    const dirty = draft.port !== draft.basePort || draft.source !== draft.baseSource;
    const rule = attempt.state.nat[draft.index];
    const matches = !!rule && draft.port === rule.port && draft.source === sourceText(rule.source);
    if (!dirty || matches) {
      setDraft(makeDraft(attempt));
      setStale(false);
    } else {
      setStale(true);
    }
  }, [attempt, draft, syncToken]);

  const rule = attempt.state.nat[draft.index];
  const readOnly = isReadOnlyIncident(attempt.state);
  const supported = natCapability(vendor);
  const scenarioReady = attempt.scenario === 'nat';
  const editable = supported && scenarioReady && !readOnly && !!rule;
  const change: NatChange = { action: 'set', index: draft.index, port: draft.port, source: draft.source };
  const preview = previewNatChange(attempt.state, change);
  const validationError = editable && !preview.valid ? preview.errors[0] : undefined;
  const dirty = draft.port !== draft.basePort || draft.source !== draft.baseSource;
  const canApply = editable && !stale && dirty && preview.valid && !busy;

  let unavailable: string | undefined;
  if (readOnly) unavailable = DIAGNOSIS_ONLY;
  else if (!supported) unavailable = 'Konfigurasi NAT terstruktur baru tersedia untuk RouterOS. Gunakan CLI untuk profil ini.';
  else if (!scenarioReady) unavailable = 'Panel konfigurasi terstruktur untuk tiket ini belum tersedia. Gunakan CLI untuk perubahan konfigurasi.';
  else if (!rule) unavailable = 'Belum ada aturan NAT untuk diedit. Tambahkan aturan lewat CLI, lalu muat ulang panel.';

  function selectRule(value: string) {
    const index = Number(value);
    const next = attempt.state.nat[index];
    if (!next) return;
    setDraft((current) => ({
      ...current,
      index,
      port: next.port,
      source: sourceText(next.source),
      basePort: next.port,
      baseSource: sourceText(next.source),
    }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canApply || !preview.change) return;
    const after = preview.after[draft.index];
    const afterSource = after?.source ? formatCidr(after.source) : 'semua sumber';
    const afterPort = after ? VENDOR_PORTS[vendor][after.port] : '';
    onApply(preview.change, `Ubah NAT ${draft.index + 1}: sumber ${afterSource} · keluar ${afterPort}`, draft.baseRevision);
  }

  function reload() {
    setDraft(makeDraft(attempt));
    setStale(false);
  }

  const client = device === 'a' ? 'a' : 'b';
  const link = device === 'router' ? false : probe(attempt.state, 'gateway', client).ok;
  const clientIp = client === 'a' ? LAB_ADDRESSES.clientA : LAB_ADDRESSES.clientB;

  return (
    <section className="configuration-panel" aria-label="Konfigurasi perangkat"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}>
      <div className="config-toolbar">
        <div className="config-devices" role="group" aria-label="Perangkat konfigurasi">
          <button type="button" aria-pressed={device === 'router'} onClick={() => onDevice('router')}><Router size={16} /> Router</button>
          {(['a', 'b'] as const).map((item) => (
            <button key={item} type="button" aria-pressed={device === item} onClick={() => onDevice(item)}><Monitor size={15} /> PC {item.toUpperCase()}</button>
          ))}
        </div>
        <button type="button" className="text-button config-close" onClick={onClose}><ArrowLeft size={16} /> Kembali ke terminal</button>
      </div>
      {device === 'router' ? (
        <div className="panel config-panel">
          <div className="panel-title"><h2>Konfigurasi router</h2></div>
          {unavailable ? (
            <>
              <p className="notice config-notice" role="status">{unavailable}</p>
              <button type="button" className="primary-button" disabled>Terapkan</button>
            </>
          ) : (
            <form className="config-form" onSubmit={submit}>
              <div className="config-field">
                <label htmlFor="config-rule">Aturan NAT</label>
                <select id="config-rule" value={draft.index} disabled={busy} onChange={(event) => selectRule(event.target.value)}>
                  {attempt.state.nat.map((item, index) => (
                    <option key={index} value={index}>
                      #{index} · {VENDOR_PORTS[vendor][item.port]} · {item.source ? formatCidr(item.source) : 'semua sumber'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="config-field">
                <label htmlFor="config-port">Antarmuka keluar</label>
                <select id="config-port" value={draft.port} disabled={busy}
                  onChange={(event) => setDraft((current) => ({ ...current, port: event.target.value as PortId }))}>
                  {PORTS.map((port) => <option key={port} value={port}>{VENDOR_PORTS[vendor][port]}</option>)}
                </select>
              </div>
              <div className="config-field">
                <label htmlFor="config-source">Sumber subnet</label>
                <input id="config-source" value={draft.source} disabled={busy}
                  aria-invalid={!!validationError}
                  aria-describedby={validationError ? 'config-source-error' : undefined}
                  autoComplete="off" spellCheck={false} placeholder="192.168.10.0/24"
                  onChange={(event) => setDraft((current) => ({ ...current, source: event.target.value }))} />
                {validationError && <p id="config-source-error" className="field-error" role="alert">{validationError}</p>}
              </div>
              <div className="config-diff" aria-label="Pratinjau perubahan">
                <div><span>Sebelum</span><code>{describeNatRule(attempt.state.nat[draft.index], vendor)}</code></div>
                <div><span>Sesudah</span><code>{preview.valid ? describeNatRule(preview.after[draft.index], vendor) : 'Perubahan belum valid.'}</code></div>
              </div>
              {stale && <div className="notice config-stale" role="alert">
                <span>Sesi berubah setelah perubahan CLI. Muat ulang untuk melanjutkan.</span>
                <button type="button" className="secondary-button" onClick={reload}>Muat ulang</button>
              </div>}
              {error && <p className="notice config-notice" role="alert">{error.detail}</p>}
              <div className="config-actions">
                <button type="submit" className="primary-button" disabled={!canApply}>Terapkan</button>
                <button type="button" className="secondary-button" disabled={busy} onClick={onUndo}>Batalkan perubahan GUI</button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div className="panel config-panel">
          <div className="panel-title"><h2>Ringkasan PC {device.toUpperCase()}</h2></div>
          <dl className="pc-summary" aria-label={`Ringkasan PC ${device.toUpperCase()}`}>
            <dt>Alamat IP</dt><dd>{clientIp}/24</dd>
            <dt>Gateway</dt><dd>{LAB_ADDRESSES.lan}</dd>
            <dt>DNS</dt><dd>{attempt.state.clientDns[client]}</dd>
            <dt>Status tautan</dt><dd>{link ? 'Aktif' : 'Terputus'}</dd>
          </dl>
          <p className="config-readonly">Ringkasan hanya-baca. Perubahan alamat PC dilakukan lewat CLI pada tab Terminal.</p>
        </div>
      )}
    </section>
  );
}

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronRight, Plus, RefreshCw, RotateCcw, Terminal as TerminalIcon, Trash2, X } from 'lucide-react';
import {
  PORTS, VENDOR_PORTS, formatCidr, previewNatChange,
  type LabState, type NatChange, type PortId, type Vendor,
} from './engine';
import type { Attempt } from './session';

type Props = {
  attempt: Attempt;
  vendor: Vendor;
  busy: boolean;
  readOnly: boolean;
  onApply: (change: NatChange, label: string, baseRevision: number) => void;
  onUndo: () => void;
  error?: { detail: string; code?: string };
  syncToken: number;
};

type Draft = {
  mode: 'edit' | 'add';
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
  if (attempt.state.nat.length === 0) {
    return {
      mode: 'add', index: -1, port: 'wan', source: '',
      basePort: 'wan', baseSource: '', baseRevision: attempt.revision,
    };
  }
  const index = latestWanIndex(attempt.state);
  const rule = attempt.state.nat[index];
  const source = sourceText(rule.source);
  return {
    mode: 'edit', index, port: rule.port, source,
    basePort: rule.port, baseSource: source, baseRevision: attempt.revision,
  };
}

function describeNatRule(rule: LabState['nat'][number] | undefined, vendor: Vendor): string {
  if (!rule) return 'Tidak ada aturan.';
  return `Sumber ${rule.source ? formatCidr(rule.source) : 'semua'} · keluar ${VENDOR_PORTS[vendor][rule.port]}`;
}

export function MikrotikWinbox({
  attempt, vendor, busy, readOnly, onApply, onUndo, error, syncToken,
}: Props) {
  const [draft, setDraft] = useState<Draft>(() => makeDraft(attempt));
  const [stale, setStale] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(true);
  const [tab, setTab] = useState<'general' | 'action'>('general');
  const lastRevision = useRef(attempt.revision);
  const lastSyncToken = useRef(syncToken);

  useEffect(() => {
    if (syncToken !== lastSyncToken.current) {
      lastSyncToken.current = syncToken;
      lastRevision.current = attempt.revision;
      setDraft(makeDraft(attempt));
      setStale(false);
      setDialogOpen(true);
      return;
    }
    if (attempt.revision === lastRevision.current) return;
    lastRevision.current = attempt.revision;
    if (draft.mode === 'add') {
      setStale(true);
      return;
    }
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

  const rule = draft.mode === 'edit' ? attempt.state.nat[draft.index] : undefined;
  const change: NatChange = draft.mode === 'add'
    ? { action: 'add', port: draft.port, source: draft.source.trim() === '' ? null : draft.source }
    : { action: 'set', index: draft.index, port: draft.port, source: draft.source };
  const preview = readOnly ? undefined : previewNatChange(attempt.state, change);
  const validationError = preview?.errors[0];
  const dirty = draft.mode === 'add' || draft.port !== draft.basePort || draft.source !== draft.baseSource;
  const canApply = !readOnly && !stale && dirty && !!preview?.valid && !busy;
  const canRemove = !readOnly && draft.mode === 'edit' && !!rule && !stale && !busy;

  function selectRule(index: number) {
    const next = attempt.state.nat[index];
    if (!next) return;
    setDraft({
      mode: 'edit', index, port: next.port, source: sourceText(next.source),
      basePort: next.port, baseSource: sourceText(next.source), baseRevision: attempt.revision,
    });
    setTab('general');
    setDialogOpen(true);
  }

  function addRule() {
    if (readOnly || stale || busy) return;
    setDraft({
      mode: 'add', index: -1, port: 'wan', source: '',
      basePort: 'wan', baseSource: '', baseRevision: attempt.revision,
    });
    setTab('general');
    setDialogOpen(true);
  }

  function removeRule() {
    if (!canRemove || !rule) return;
    onApply(
      { action: 'remove', index: draft.index },
      `Hapus NAT ${draft.index + 1}: ${describeNatRule(rule, vendor)}`,
      attempt.revision,
    );
  }

  function reload() {
    setDraft(makeDraft(attempt));
    setStale(false);
    setTab('general');
    setDialogOpen(true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canApply || !preview?.change) return;
    if (draft.mode === 'add') {
      const added = preview.after[preview.after.length - 1];
      const addedSource = added?.source ? formatCidr(added.source) : 'semua sumber';
      const addedPort = added ? VENDOR_PORTS[vendor][added.port] : '';
      onApply(preview.change, `Tambah NAT ${preview.after.length}: sumber ${addedSource} · keluar ${addedPort}`, draft.baseRevision);
      return;
    }
    const after = preview.after[draft.index];
    const afterSource = after?.source ? formatCidr(after.source) : 'semua sumber';
    const afterPort = after ? VENDOR_PORTS[vendor][after.port] : '';
    onApply(preview.change, `Ubah NAT ${draft.index + 1}: sumber ${afterSource} · keluar ${afterPort}`, draft.baseRevision);
  }

  function rowKey(event: KeyboardEvent<HTMLTableRowElement>, index: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectRule(index);
    }
  }

  const beforeText = draft.mode === 'add'
    ? 'Belum ada aturan baru.'
    : describeNatRule(attempt.state.nat[draft.index], vendor);
  let afterText = readOnly ? beforeText : 'Perubahan belum valid.';
  if (preview?.valid) {
    afterText = draft.mode === 'add'
      ? describeNatRule(preview.after[preview.after.length - 1], vendor)
      : describeNatRule(preview.after[draft.index], vendor);
  }
  const dialogTitle = draft.mode === 'add' ? 'Tambah aturan NAT' : `Properti NAT #${draft.index + 1}`;
  const sessionNotices = (
    <>
      {stale && <div className="notice config-stale" role="alert">
        <span>Sesi berubah setelah perubahan CLI. Muat ulang untuk melanjutkan.</span>
        <button type="button" className="secondary-button" onClick={reload}>Muat ulang</button>
      </div>}
      {error && <p className="notice config-notice" role="alert">{error.detail}</p>}
    </>
  );

  const dialog = (
    <div className="winbox-backdrop">
      <form className="winbox-dialog" aria-label={dialogTitle} onSubmit={submit}>
        <div className="winbox-dialog-titlebar">
          <span>{dialogTitle}</span>
          <button type="button" aria-label="Tutup properti" onClick={() => setDialogOpen(false)}><X size={14} /></button>
        </div>
        <div className="winbox-tabs" role="tablist" aria-label="Bagian properti">
          <button type="button" role="tab" aria-selected={tab === 'general'} onClick={() => setTab('general')}>General</button>
          <button type="button" role="tab" aria-selected={tab === 'action'} onClick={() => setTab('action')}>Action</button>
        </div>
        <div className="winbox-dialog-body">
          {tab === 'general' ? (
            <>
              <div className="winbox-field">
                <label htmlFor="config-chain">Chain</label>
                <select id="config-chain" value="srcnat" disabled>
                  <option value="srcnat">srcnat</option>
                </select>
              </div>
              <div className="winbox-field">
                <label htmlFor="config-port">Antarmuka keluar</label>
                <select id="config-port" value={draft.port} disabled={readOnly || busy}
                  onChange={(event) => setDraft((current) => ({ ...current, port: event.target.value as PortId }))}>
                  {PORTS.map((port) => <option key={port} value={port}>{VENDOR_PORTS[vendor][port]}</option>)}
                </select>
              </div>
              <div className="winbox-field">
                <label htmlFor="config-source">Sumber subnet</label>
                <input id="config-source" value={draft.source} disabled={readOnly || busy}
                  aria-invalid={!!validationError}
                  aria-describedby={validationError ? 'config-source-error' : undefined}
                  autoComplete="off" spellCheck={false} placeholder="Alamat IPv4/prefix"
                  onChange={(event) => setDraft((current) => ({ ...current, source: event.target.value }))} />
                {validationError && <p id="config-source-error" className="field-error" role="alert">{validationError}</p>}
              </div>
            </>
          ) : (
            <dl className="winbox-action-summary">
              <dt>Rantai</dt><dd>srcnat</dd>
              <dt>Tindakan</dt><dd>masquerade</dd>
              <dt>Keluar</dt><dd>{VENDOR_PORTS[vendor][draft.port]}</dd>
              <dt>Sumber</dt><dd>{draft.source.trim() || 'semua sumber'}</dd>
            </dl>
          )}
          {sessionNotices}
          <div className="config-diff" aria-label="Pratinjau perubahan">
            <div><span>Sebelum</span><code>{beforeText}</code></div>
            <div><span>Sesudah</span><code>{afterText}</code></div>
          </div>
        </div>
        <div className="winbox-dialog-actions">
          <button type="submit" className="primary-button" disabled={!canApply}>Terapkan</button>
          <button type="button" className="secondary-button" disabled={readOnly || busy} onClick={onUndo}>Batalkan perubahan GUI</button>
          <button type="button" className="secondary-button" onClick={() => setDialogOpen(false)}>Tutup</button>
        </div>
      </form>
    </div>
  );

  return (
    <div className="winbox-window">
      <div className="winbox-titlebar">
        <span className="winbox-title">Winbox — RouterOS 7 · NAT</span>
        <span className="winbox-controls" aria-hidden="true"><i /><i /><i /></span>
      </div>
      <div className="winbox-toolbar">
        <button type="button" className="winbox-tool" onClick={addRule} disabled={readOnly || stale || busy}>
          <Plus size={15} /> Tambah
        </button>
        <button type="button" className="winbox-tool" onClick={removeRule} disabled={!canRemove}>
          <Trash2 size={15} /> Hapus
        </button>
        <button type="button" className="winbox-tool" onClick={onUndo} disabled={readOnly || busy}>
          <RotateCcw size={15} /> Undo
        </button>
        <button type="button" className="winbox-tool" onClick={reload} disabled={busy}>
          <RefreshCw size={15} /> Segarkan
        </button>
        <span className="winbox-toolbar-meta">{attempt.state.nat.length} aturan · revisi {attempt.revision}</span>
      </div>
      <div className="winbox-body">
        <nav className="winbox-tree" aria-label="Navigasi Winbox">
          <div className="winbox-tree-head">Quick Set</div>
          <ul className="winbox-tree-list">
            <li><span className="winbox-tree-item">Antarmuka</span></li>
            <li>
              <span className="winbox-tree-group"><ChevronDown size={12} /> IP</span>
              <ul>
                <li><span className="winbox-tree-item sub">Alamat</span></li>
                <li><span className="winbox-tree-item sub">Rute</span></li>
                <li><span className="winbox-tree-item sub">DNS</span></li>
                <li><span className="winbox-tree-item sub active" aria-current="page">Firewall / NAT</span></li>
              </ul>
            </li>
            <li><span className="winbox-tree-group"><ChevronRight size={12} /> Firewall</span></li>
            <li><span className="winbox-tree-item"><TerminalIcon size={13} /> Terminal Baru</span></li>
          </ul>
        </nav>
        <div className="winbox-main">
          <div className="winbox-main-head">
            <h2>IP &gt; Firewall &gt; NAT</h2>
            <span className="winbox-badge">chain srcnat</span>
          </div>
          {readOnly && <p className="notice config-notice" role="status">Perubahan tidak diizinkan pada tiket ini.</p>}
          <div className="winbox-table-wrap">
            <table className="winbox-table" aria-label="Daftar aturan NAT">
              <thead>
                <tr><th>#</th><th>Chain</th><th>Sumber</th><th>Keluar</th><th>Tindakan</th></tr>
              </thead>
              <tbody>
                {attempt.state.nat.length === 0 ? (
                  <tr><td colSpan={5} className="winbox-empty">Belum ada aturan NAT.</td></tr>
                ) : attempt.state.nat.map((item, index) => {
                  const selected = draft.mode === 'edit' && draft.index === index;
                  return (
                    <tr key={index} className={selected ? 'selected' : undefined} aria-selected={selected}
                      tabIndex={0} onClick={() => selectRule(index)} onKeyDown={(event) => rowKey(event, index)}>
                      <td>{index}</td>
                      <td>srcnat</td>
                      <td><code>{item.source ? formatCidr(item.source) : 'semua'}</code></td>
                      <td>{VENDOR_PORTS[vendor][item.port]}</td>
                      <td>masquerade</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!dialogOpen && sessionNotices}
          <p className="winbox-hint">
            Klik baris untuk membuka properti.
          </p>
          {dialogOpen && dialog}
        </div>
      </div>
      <div className="winbox-statusbar">
        <span>{busy ? 'Menerapkan…' : 'Siap'}</span>
        <span>{attempt.state.nat.length} aturan · revisi {attempt.revision}</span>
      </div>
    </div>
  );
}

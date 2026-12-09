import { ArrowLeft, Monitor, Router } from 'lucide-react';
import {
  LAB_ADDRESSES, isReadOnlyIncident, natCapability, probe,
  type NatChange, type Vendor,
} from './engine';
import type { Attempt } from './session';
import { MikrotikWinbox } from './MikrotikWinbox';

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

export function ConfigurationPanel({
  attempt, vendor, busy, device, onDevice, onApply, onUndo, onClose, error, syncToken,
}: Props) {
  const readOnly = isReadOnlyIncident(attempt.state);
  const supported = natCapability(vendor);

  const client = device === 'a' ? 'a' : 'b';
  const gatewayReachable = device !== 'router' && probe(attempt.state, 'gateway', client).status === 'passed';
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
        supported ? (
          <MikrotikWinbox attempt={attempt} vendor={vendor} busy={busy} readOnly={readOnly} onApply={onApply} onUndo={onUndo}
            error={error} syncToken={syncToken} />
        ) : (
          <div className="panel config-panel">
            <div className="panel-title"><h2>Konfigurasi router</h2></div>
            <p className="notice config-notice" role="status">Panel penyuntingan belum tersedia untuk profil ini.</p>
            <button type="button" className="primary-button" disabled>Terapkan</button>
          </div>
        )
      ) : (
        <div className="panel config-panel">
          <div className="panel-title"><h2>Ringkasan PC {device.toUpperCase()}</h2></div>
          <dl className="pc-summary" aria-label={`Ringkasan PC ${device.toUpperCase()}`}>
            <dt>Alamat IP</dt><dd>{clientIp}/24</dd>
            <dt>Gateway</dt><dd>{LAB_ADDRESSES.lan}</dd>
            <dt>DNS</dt><dd>{attempt.state.clientDns[client]}</dd>
            <dt>Akses gateway</dt><dd>{gatewayReachable ? 'Terjangkau' : 'Tidak terjangkau'}</dd>
          </dl>
          <p className="config-readonly">Ringkasan hanya-baca. Perubahan alamat PC dilakukan lewat CLI pada tab Terminal.</p>
        </div>
      )}
    </section>
  );
}

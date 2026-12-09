import { Cloud, Globe2, Laptop, Router } from 'lucide-react';

export function Topology({ lan = true, wan = true }: { lan?: boolean; wan?: boolean }) {
  return (
    <div className="topology" aria-label="Topologi PC pelanggan, router CPE, gateway ISP, dan layanan">
      <div className="node"><span><Laptop size={23} /></span><b>PC A / B</b><small>Pelanggan</small></div>
      <i className={lan ? 'connected' : ''} aria-label={lan ? 'LAN aktif' : 'LAN putus'} title={lan ? 'LAN aktif' : 'LAN putus'} />
      <div className="node gateway"><span><Router size={23} /></span><b>Router CPE</b><small>192.168.10.1</small></div>
      <i className={wan ? 'connected' : ''} aria-label={wan ? 'WAN aktif' : 'WAN putus'} title={wan ? 'WAN aktif' : 'WAN putus'} />
      <div className="node"><span><Cloud size={24} /></span><b>Gateway ISP</b><small>203.0.113.1</small></div>
      <i className="unverified-link" title="Jalur upstream simulasi" />
      <div className="node"><span><Globe2 size={23} /></span><b>Layanan</b><small>status.lab.test</small></div>
    </div>
  );
}

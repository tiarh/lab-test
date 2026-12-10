import { Cloud, Globe2, Laptop, Router, Server } from 'lucide-react';
import type { deriveTopology, TopologyNodeId } from './engine/topology';

type Props = {
  topology: ReturnType<typeof deriveTopology>;
  selected?: TopologyNodeId;
  onSelect: (node: TopologyNodeId) => void;
};

const icons = { a: Laptop, b: Laptop, router: Router, isp: Cloud, dns: Server, web: Globe2 };
const columns: ReadonlyArray<readonly TopologyNodeId[]> = [['a', 'b'], ['router'], ['isp'], ['dns', 'web']];
const linkLabels: Record<string, string> = {
  'a-router': 'Tautan LAN PC A',
  'b-router': 'Tautan LAN PC B',
  'router-isp': 'Tautan WAN',
  'isp-dns': 'Tautan ke Resolver DNS',
  'isp-web': 'Tautan ke Layanan',
};
const adminLabels = { enabled: 'Administratif aktif', disabled: 'Administratif nonaktif', unknown: 'Administratif tidak dipantau' };
const linkStates = { up: 'Link aktif', down: 'Link turun', unknown: 'Link tidak dipantau' };

export function Topology({ topology, selected, onSelect }: Props) {
  const nodes = new Map(topology.nodes.map((node) => [node.id, node]));

  return (
    <>
      <div className="topology" aria-label="Perangkat jaringan">
        {columns.map((column) => (
          <div className="topology-lane" key={column[0]}>
            {column.map((id) => {
              const node = nodes.get(id);
              if (!node) return null;
              const Icon = icons[id];
              return (
                <button
                  key={id} type="button" className="topology-node" aria-label={`Buka konsol ${node.label}`}
                  aria-describedby={`topology-address-${id}`}
                  aria-controls="terminal-workspace" aria-pressed={selected === id} onClick={() => onSelect(id)}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span>{node.label}</span>
                  <span className="topology-addresses" id={`topology-address-${id}`}>
                    {node.addresses.length ? node.addresses.map((address, index) => <small key={index}>{address}</small>) : <small>IP belum diatur</small>}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <ul className="topology-links" aria-label="Status tautan jaringan">
        {topology.links.map((link) => (
          <li key={link.id}>
            <div className="topology-link" role="group" aria-label={linkLabels[link.id]}>
              <div>
                <strong>{nodes.get(link.from)?.label} <span aria-hidden="true">↔</span> {nodes.get(link.to)?.label}</strong>
                {link.routerInterface && (
                  <small>Router CPE · <code>{link.routerInterface}</code> · {link.routerAddress ?? 'IP belum diatur'}</small>
                )}
              </div>
              <div className="topology-link-state">
                <span className={`link-state link-state-${link.oper}`}>{linkStates[link.oper]}</span>
                {link.admin !== 'unknown' && <small>{adminLabels[link.admin]}</small>}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

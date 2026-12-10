import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { CornerDownLeft, Monitor, Router } from 'lucide-react';
import type { TopologyNode, TopologyNodeId } from './engine/topology';
import '@xterm/xterm/css/xterm.css';

type Source = 'router' | 'client';

type Props = {
  routerLog: string[];
  clientLog: string[];
  prompt: string;
  device: TopologyNodeId;
  inspection?: TopologyNode;
  busy: boolean;
  active?: boolean;
  onDevice: (device: TopologyNodeId) => void;
  onCommand: (source: Source, input: string) => void;
};

export function TerminalPanel({ routerLog, clientLog, prompt, device, inspection, busy, active = true, onDevice, onCommand }: Props) {
  const source: Source = device === 'a' || device === 'b' ? 'client' : 'router';
  const [input, setInput] = useState('');
  const [histories, setHistories] = useState<Record<Source, string[]>>({ router: [], client: [] });
  const [historyIndex, setHistoryIndex] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const fitAddon = useRef<FitAddon | null>(null);
  const drawn = useRef<{ device: TopologyNodeId; count: number } | undefined>(undefined);
  const log = inspection
    ? [inspection.label, ...inspection.addresses.map((address) => `Alamat IP: ${address}`), 'Konsol infrastruktur simulasi · baca saja.']
    : source === 'router' ? routerLog : clientLog;

  useEffect(() => {
    setInput('');
    setHistoryIndex(0);
  }, [device]);

  useEffect(() => {
    if (!container.current) return;
    const console = new Terminal({
      disableStdin: true, convertEol: true, cursorInactiveStyle: 'none',
      fontFamily: "'Cascadia Code', Consolas, monospace", fontSize: 13, lineHeight: 1.25,
      theme: { background: '#192520', foreground: '#d0e1d5', selectionBackground: '#3c594b' },
    });
    const fit = new FitAddon();
    console.loadAddon(fit);
    console.open(container.current);
    if (console.textarea) console.textarea.tabIndex = -1;
    const observer = new ResizeObserver(() => {
      if (container.current && container.current.offsetWidth > 0) fit.fit();
    });
    observer.observe(container.current);
    terminal.current = console;
    fitAddon.current = fit;
    drawn.current = undefined;
    return () => {
      observer.disconnect();
      terminal.current = null;
      fitAddon.current = null;
      console.dispose();
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      if (container.current && container.current.offsetWidth > 0) fitAddon.current?.fit();
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  useEffect(() => {
    const console = terminal.current;
    if (!console) return;
    const previous = drawn.current;
    const append = previous?.device === device && previous.count <= log.length;
    if (!append) console.reset();
    const next = log.slice(append ? previous.count : 0).join('\n');
    if (next) console.write(next + '\n', () => console.scrollToBottom());
    drawn.current = { device, count: log.length };
  }, [device, log]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim() || busy) return;
    const entered = input.trim();
    setHistories((history) => ({ ...history, [source]: [...history[source], entered].slice(-50) }));
    onCommand(source, entered);
    setHistoryIndex(0);
    setInput('');
  }

  return (
    <section className="terminal-panel" aria-label="Terminal latihan">
      <div className="terminal-toolbar">
        <div className="console-tabs" role="group" aria-label="Perangkat terminal">
          <button type="button" aria-pressed={device === 'router'} onClick={() => onDevice('router')}><Router size={16} /> Router CLI</button>
          {(['a', 'b'] as const).map((client) => (
            <button key={client} type="button" aria-pressed={device === client} onClick={() => onDevice(client)}>
              <Monitor size={15} /> PC {client.toUpperCase()}
            </button>
          ))}
        </div>
        {inspection && <p className="console-inspection-label">{inspection.label} · Baca saja</p>}
      </div>
      <div className="terminal-output" ref={container} aria-hidden="true" />
      <div className="sr-only" role="log" aria-label="Output terminal">{log.slice(-40).join('\n')}</div>
      {!inspection && <form className="command-form" onSubmit={submit}>
        <span className="command-prompt" aria-hidden="true">{source === 'router' ? prompt : `PC-${device.toUpperCase()}>`}</span>
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            const history = histories[source];
            if (!['ArrowUp', 'ArrowDown'].includes(event.key) || !history.length) return;
            event.preventDefault();
            const next = Math.max(0, Math.min(history.length, historyIndex + (event.key === 'ArrowUp' ? 1 : -1)));
            setHistoryIndex(next);
            setInput(next ? history[history.length - next] : '');
          }}
          aria-label={source === 'router' ? 'Perintah CLI' : 'Perintah PC'}
          autoCapitalize="off" autoComplete="off" spellCheck={false} maxLength={600}
          placeholder={source === 'router' ? 'Ketik perintah…' : 'ping, ipconfig, nslookup…'}
        />
        <button type="submit" aria-label="Jalankan perintah" disabled={busy || !input.trim()}><CornerDownLeft size={16} /></button>
      </form>}
    </section>
  );
}

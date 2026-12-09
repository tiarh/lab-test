import { executeCommand, executeClientCommand, type LabState } from './engine';

export type CommandRequest = {
  id: number;
  state: LabState;
  input: string;
  source: 'router' | 'client';
  client: 'a' | 'b';
};

export type CommandResponse = {
  id: number;
  state: LabState;
  lines: string[];
};

self.onmessage = ({ data }: MessageEvent<CommandRequest>) => {
  try {
    const result = data.source === 'router'
      ? executeCommand(data.state, data.input)
      : executeClientCommand(data.state, data.input, data.client);
    self.postMessage({ id: data.id, ...result } satisfies CommandResponse);
  } catch {
    self.postMessage({
      id: data.id, state: data.state, lines: ['Perintah gagal diproses. Konfigurasi tidak berubah.'],
    } satisfies CommandResponse);
  }
};

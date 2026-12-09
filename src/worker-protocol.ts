import {
  applyNatChange, configurationKey, executeClientCommand, executeCommand,
  type LabState, type NatChange,
} from './engine';

export type WorkerRequestKind = 'command' | 'configure';
export type WorkerErrorCode = 'stale' | 'read-only' | 'unsupported' | 'invalid' | 'failed';

export interface CommandRequest {
  kind: 'command';
  id: number;
  state: LabState;
  input: string;
  source?: 'router' | 'client';
  client?: 'a' | 'b';
  expectedRevision: number;
}

export interface ConfigureRequest {
  kind: 'configure';
  id: number;
  state: LabState;
  expectedRevision: number;
  change: NatChange;
}

export type WorkerRequest = CommandRequest | ConfigureRequest;

export interface WorkerResponse {
  id: number;
  kind: WorkerRequestKind;
  state: LabState;
  lines: string[];
  accepted: boolean;
  changed?: boolean;
  code?: WorkerErrorCode;
  detail?: string;
}

export interface WorkerSession {
  lastRevision: number;
}

const STALE = 'Sesi sudah berubah. Muat ulang keadaan terbaru sebelum menerapkan perubahan.';
const FAILED = 'Perintah gagal diproses. Konfigurasi tidak berubah.';

export function createWorkerSession(): WorkerSession {
  return { lastRevision: -1 };
}

export function handleWorkerRequest(session: WorkerSession, request: WorkerRequest): WorkerResponse {
  const { id, kind, state } = request;
  if (request.expectedRevision < session.lastRevision) {
    return { id, kind, state, lines: [STALE], accepted: false, changed: false, code: 'stale', detail: STALE };
  }
  try {
    if (request.kind === 'configure') {
      const result = applyNatChange(request.state, request.change);
      if (!result.accepted) {
        return {
          id, kind, state: request.state, lines: result.lines,
          accepted: false, changed: false, code: result.code ?? 'failed', detail: result.detail,
        };
      }
      session.lastRevision = Math.max(session.lastRevision, request.expectedRevision + (result.changed ? 1 : 0));
      return {
        id, kind, state: result.state, lines: result.lines,
        accepted: true, changed: result.changed,
      };
    }
    const result = request.source === 'client'
      ? executeClientCommand(request.state, request.input, request.client ?? 'a')
      : executeCommand(request.state, request.input);
    const changed = configurationKey(result.state) !== configurationKey(request.state);
    session.lastRevision = Math.max(session.lastRevision, request.expectedRevision + (changed ? 1 : 0));
    return { id, kind, state: result.state, lines: result.lines, accepted: true, changed };
  } catch {
    return { id, kind, state: request.state, lines: [FAILED], accepted: false, changed: false, code: 'failed', detail: FAILED };
  }
}

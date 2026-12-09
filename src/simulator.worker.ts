import { createWorkerSession, handleWorkerRequest, type WorkerRequest, type WorkerResponse } from './worker-protocol';

const session = createWorkerSession();

self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  self.postMessage(handleWorkerRequest(session, data) satisfies WorkerResponse);
};

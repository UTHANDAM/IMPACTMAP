import { EventEmitter } from 'node:events';

export type PipelineStage =
  | 'validating'
  | 'hashing'
  | 'extracting'
  | 'chunking'
  | 'embedding'
  | 'extracting_claims'
  | 'diffing'
  | 'completed'
  | 'duplicate'
  | 'ocr_required'
  | 'error';

export interface WorkspaceRealtimeEvent {
  id: string;
  workspaceId: string;
  type: 'pipeline_progress' | 'workspace_updated';
  timestamp: string;
  payload: {
    stage?: PipelineStage;
    filename?: string;
    documentId?: string;
    versionLabel?: string;
    progressPct?: number;
    message: string;
    reason?: string;
  };
}

class RealtimeBus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  public emit(event: Omit<WorkspaceRealtimeEvent, 'id' | 'timestamp'>): void {
    const fullEvent: WorkspaceRealtimeEvent = {
      ...event,
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
    };
    this.emitter.emit(`ws:${event.workspaceId}`, fullEvent);
  }

  public subscribe(workspaceId: string, handler: (event: WorkspaceRealtimeEvent) => void): () => void {
    const channel = `ws:${workspaceId}`;
    this.emitter.on(channel, handler);
    return () => {
      this.emitter.off(channel, handler);
    };
  }
}

export const realtimeBus = new RealtimeBus();

import type { ContentSource, PendingModal, Result, TabsData, UserStepDetails } from '@src/browser-control';

export interface LayerPort {
  call(tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<Result>;
  tabs(): Promise<TabsData>;
  tabInfo(tabId: number): { rev: number; pending: PendingModal[] } | null;
  wrap(text: string, source: ContentSource): string;
}

export interface HandoverRequest {
  toolCallId: string;
  tabId: number;
  details: UserStepDetails;
  partial: unknown;
}

export interface HostPort {
  handover(request: HandoverRequest, signal: AbortSignal): Promise<'given-back' | 'cancelled'>;
}

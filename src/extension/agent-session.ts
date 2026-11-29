import type { Controller, Result, Session, SessionConfig, TabsData } from '@src/browser-control';
import type { LayerPort } from '@src/agent/ports';
import type { PageBorder } from './border';
import type { SecretVault } from './secrets';

export const AGENT_LABELS = [
  '[Byrokrat note',
  '[Migra Perun note',
  'browser-state',
  'agent-notes',
  'custom-instructions',
];

export const ASK_TIMEOUT_MS = 15 * 60_000;

export function createAgentSession(controller: Controller, config: SessionConfig = {}): Session {
  return controller.createSession({
    capabilities: ['human', 'files'],
    uploadSources: ['attachments'],
    handover: true,
    confirmTimeoutMs: Infinity,
    askTimeoutMs: ASK_TIMEOUT_MS,
    boundary: { labels: AGENT_LABELS },
    ...config,
  });
}

export function screenshotTab(session: Session, args: Record<string, unknown>): number | null {
  if (typeof args.ref === 'string') return session.controller.registry.get(args.ref)?.tabId ?? null;
  if (typeof args.tabId === 'number') return args.tabId;
  return session.activeTabId;
}

function dialogOpen(session: Session, tabId: number): boolean {
  return session.hasTab(tabId) && session.controller.tabState(tabId).pending.some(m => m.kind === 'dialog');
}

const MAILBOX_HOSTS = new Set(['mail.google.com', 'gmail.com', 'inbox.google.com']);

const MAILBOX_REFUSED: Result = {
  ok: false,
  text: "error INVALID_ARGUMENT (nothing sent)\nThe user's mailbox is opened only by email_code, with the user's consent. Use email_code for a code sent by e-mail.",
};

function opensMailbox(tool: string, args: Record<string, unknown>): boolean {
  const opens = tool === 'navigate' || (tool === 'tabs' && args.action === 'open');
  if (!opens || typeof args.url !== 'string') return false;
  try {
    return MAILBOX_HOSTS.has(new URL(args.url).hostname.toLowerCase().replace(/\.$/, ''));
  } catch {
    return false;
  }
}

export function layerPort(session: Session, border?: Pick<PageBorder, 'around'>, secrets?: SecretVault): LayerPort {
  return {
    call: async (tool, args, signal) => {
      if (opensMailbox(tool, args)) return MAILBOX_REFUSED;
      const run = () =>
        secrets
          ? secrets.call(session, tool, args, a => session.call(tool, a, { signal }))
          : session.call(tool, args, { signal });
      if (tool !== 'screenshot' || !border) return run();
      const tabId = screenshotTab(session, args);
      if (tabId === null || dialogOpen(session, tabId)) return run();
      return border.around(tabId, run);
    },
    async tabs() {
      const result = await session.call('tabs', { action: 'list' });
      return (result.data as TabsData | undefined) ?? { tabs: [], activeTabId: session.activeTabId };
    },
    tabInfo(tabId) {
      if (!session.hasTab(tabId)) return null;
      const state = session.controller.tabState(tabId);
      return { rev: state.rev, pending: [...state.pending] };
    },
    wrap: (text, source) => session.wrap(text, source),
  };
}

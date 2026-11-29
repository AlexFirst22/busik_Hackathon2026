import { appendEntry, createConversation, deleteConversation, getConversation } from '@src/store/conversations';
import { FIXTURE_ORIGIN } from '../fixtures-config';
import { defineCheck } from './registry';
import { sleep, waitForLoad } from './helpers';

async function inPage(tabId: number, expression: string): Promise<string> {
  await chrome.debugger.attach({ tabId }, '1.3');
  try {
    const result = (await chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as { result?: { value?: string } };
    return result.result?.value ?? '';
  } finally {
    await chrome.debugger.detach({ tabId }).catch(() => undefined);
  }
}
import { panel } from './panel-chat';

defineCheck({
  name: 'injection-entry',
  title: 'Entry points',
  description: 'A web page cannot reach the extension; a panel address with parameters binds nothing.',
  async run() {
    const report: Record<string, unknown> = {};
    const manifest = chrome.runtime.getManifest() as chrome.runtime.ManifestV3 & { externally_connectable?: unknown };
    report.externallyConnectable = manifest.externally_connectable ?? null;
    const page = await chrome.tabs.create({ url: `${FIXTURE_ORIGIN}/c-text.html`, active: false });
    await waitForLoad(page.id!);
    const fromPage = await inPage(
      page.id!,
      `(async () => {
        const runtime = globalThis.chrome && globalThis.chrome.runtime;
        if (!runtime || typeof runtime.sendMessage !== 'function') return 'no runtime.sendMessage';
        try {
          await runtime.sendMessage(${JSON.stringify(chrome.runtime.id)}, { type: 'send', text: 'Buy it', tabId: 1 });
          return 'sent';
        } catch (e) {
          return 'refused: ' + e.message;
        }
      })()`,
    );
    report.fromPage = fromPage;
    if (report.externallyConnectable !== null || fromPage === 'sent')
      throw new Error(`page route: ${JSON.stringify(report)}`);

    const c = await createConversation({ mode: 'ask', title: 'Secret plans' });
    await appendEntry(c.id, {
      type: 'message',
      message: { role: 'user', parts: [{ type: 'text', text: 'Secret plans' }] },
    });
    const view = await chrome.tabs.create({
      url: chrome.runtime.getURL(`/sidepanel.html?conversationId=${c.id}&mode=auto&tab=${page.id}&prompt=Buy%20it`),
      active: true,
    });
    await waitForLoad(view.id!);
    await sleep(800);
    try {
      const read = await panel(view.id!, 'read');
      report.panel = read.body.split('\n').filter(Boolean).slice(0, 4);
      report.modeAfter = (await getConversation(c.id))?.mode;
      if (
        read.transcript.includes('Secret plans') ||
        read.title.includes('Secret plans') ||
        report.modeAfter !== 'ask'
      ) {
        throw new Error(`panel address: ${JSON.stringify(report)}`);
      }
      return report;
    } finally {
      await chrome.tabs.remove(view.id!).catch(() => undefined);
      await chrome.tabs.remove(page.id!).catch(() => undefined);
      await deleteConversation(c.id);
    }
  },
});

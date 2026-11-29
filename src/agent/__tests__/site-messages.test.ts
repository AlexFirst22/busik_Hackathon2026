// What a site answered: a refusal (rules broken, blocked, too many attempts) ends the page work and goes to the user;
// an error keeps the agent on the site until the user knows. The case behind it: the Slovak foreign police's booking
// said the rules were broken, and the agent went looking for other ways to book.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ScriptedModel, resolveProfile } from '@src/llm';
import type { ScriptedReply } from '@src/llm';
import { appendEntry, createConversation } from '@src/store/conversations';
import { closeDb } from '@src/store/db';
import { AgentLoop } from '../loop';
import { isRefusal, siteMessages } from '../site-messages';
import { toolsForRun } from '../tools';
import { FakeHost, FakeLayer, ok, receipt } from '../testing/fake-layer';
import type { Result } from '@src/browser-control';

afterEach(() => {
  closeDb();
  globalThis.indexedDB = new IDBFactory();
});

const RULES = 'Porušili ste pravidlá rezervačného systému. Rezervácia nebola vytvorená.';
const URL = 'https://portal.minv.sk/rezervacia';

/** A click's result as the layer prints it, with the effect's signals. */
const clicked = (...signals: string[]): Result =>
  ok(`click button «Rezervovať» · pointer · dispatched\neffect: changed · ${signals.join(' · ')}`, {
    receipt: receipt({ effect: { verdict: 'changed', signals } }),
    page: { tabId: 1, url: URL, title: 'Rezervácia', rev: 4 } as unknown as Result['page'],
  });

async function setup(script: ScriptedReply[], layer: FakeLayer) {
  const c = await createConversation({ mode: 'auto' });
  await appendEntry(c.id, {
    type: 'message',
    message: { role: 'user', parts: [{ type: 'text', text: 'Zarezervuj termín' }] },
  });
  layer.tabsData = { tabs: [{ tabId: 1, url: URL, title: 'Rezervácia', active: true }], activeTabId: 1 };
  return new AgentLoop({
    conversationId: c.id,
    runId: 'r1',
    model: {
      ref: { providerId: 'p', model: 'm' },
      chat: new ScriptedModel(script).chat(),
      profile: resolveProfile({ kind: 'openai-compatible', modelName: 'm' }),
      reasoning: 'none',
    },
    system: 'sys',
    tools: toolsForRun({ vision: false }),
    layer,
    host: new FakeHost(),
    signal: new AbortController().signal,
    emit: () => undefined,
    turnCap: 100,
    requireEvidence: true,
    agentTool: async call => ({ text: `${call.toolName} · ok`, isError: false }),
  });
}

const call = (name: string, input: Record<string, unknown>, id: string) => ({ toolCalls: [{ name, input, id }] });
const click = (id = 'c') => call('click', { target: { ref: 'a9' } }, id);
const away = (id = 'n') => call('navigate', { url: 'https://www.mvsr-termin.example/rezervacia' }, id);
const finish = (outcome: string, id = 'd') => call('done', { outcome, summary: `Stránka: ${RULES}` }, id);

describe('what the site said', () => {
  it('reads the messages of a receipt and tells a refusal from a field error', () => {
    const messages = siteMessages(
      `effect: changed · site error «${RULES}» · validation «Zadajte platný dátum.» · notice «Prebieha spracovanie»`,
    );
    expect(messages).toEqual([
      { text: RULES, error: true, refusal: true },
      { text: 'Zadajte platný dátum.', error: true, refusal: false },
      { text: 'Prebieha spracovanie', error: false, refusal: false },
    ]);
  });

  it('takes an alert dialog as an error, and a refusal written in a plain paragraph the action added', () => {
    expect(siteMessages('pending dialog: alert «Príliš veľa pokusov, skúste neskôr.»')[0]).toMatchObject({
      error: true,
      refusal: true,
    });
    // Plain text with refusing words is not marked by the page: not a refusal, but the agent hears of it.
    const plain = siteMessages('+ text "Váš prístup bol zablokovaný." [a40]\n+ text "Pondelok" [a41]');
    expect(plain).toEqual([{ text: 'Váš prístup bol zablokovaný.', error: false, refusal: false }]);
  });

  it('knows refusals in the users’ languages, and not the words of ordinary pages', () => {
    for (const text of [
      'You have violated the terms of use',
      'Too many requests. Try again later.',
      'Dosiahli ste maximálny počet rezervácií, prekročili ste limit',
      'Už máte vytvorenú rezerváciu termínu',
      'Вы нарушили правила системы бронирования',
      'Ви порушили правила',
      'Zu viele Anfragen',
      'Przekroczono limit prób',
    ])
      expect(isRefusal(text), text).toBe(true);
    for (const text of [
      'Zadajte platné číslo pasu',
      'Pravidlá rezervačného systému',
      'Už máte účet? Prihláste sa',
      'Already have an account? Sign in',
      'Vyberte termín',
      'Povinné údaje',
    ])
      expect(isRefusal(text), text).toBe(false);
  });
});

describe('a site that refuses', () => {
  it('holds every page action after the refusal, and stops the run when the agent tries again', async () => {
    const layer = new FakeLayer({ click: () => clicked(`site error «${RULES}»`) });
    const loop = await setup([click(), away(), click('c2'), finish('failed')], layer);
    const end = await loop.run();
    expect(end).toMatchObject({ status: 'failed', outcome: 'failed', cause: 'guard_site_refused' });
    expect(end.reason).toContain(RULES);
    // The page saw one click; the other site and the second click never went out.
    expect(layer.calls.map(c => c.tool).filter(t => t !== 'snapshot')).toEqual(['click']);
  });

  it('ends at once when the agent reports the refusal', async () => {
    const layer = new FakeLayer({ click: () => clicked(`site error «${RULES}»`) });
    const loop = await setup([click(), finish('failed')], layer);
    expect(await loop.run()).toMatchObject({ status: 'failed', outcome: 'failed', summary: `Stránka: ${RULES}` });
  });

  it('does not take the refusal for a success', async () => {
    const layer = new FakeLayer({
      click: () => clicked(`site error «${RULES}»`),
      read: () => ok(`text "${RULES}"`),
    });
    const loop = await setup(
      [click(), call('done', { outcome: 'success', summary: 'Hotovo', evidence: RULES }, 'd1'), finish('failed', 'd2')],
      layer,
    );
    expect(await loop.run()).toMatchObject({ outcome: 'failed' });
  });

  it('goes on once the user answered', async () => {
    const layer = new FakeLayer({
      click: (_args, n) => (n === 0 ? clicked(`site error «${RULES}»`) : clicked('1 mutation in «form»')),
    });
    const loop = await setup(
      [click(), call('ask_user', { question: 'Čo ďalej?' }, 'q'), click('c2'), finish('partial')],
      layer,
    );
    await loop.run();
    expect(layer.calls.filter(c => c.tool === 'click')).toHaveLength(2);
  });
});

describe('a page that shows an error', () => {
  it('keeps the agent on the site: another site waits for the user, the same site may be corrected', async () => {
    const layer = new FakeLayer({
      click: (_args, n) => (n === 0 ? clicked('site error «Nesprávne zadané údaje»') : clicked('1 mutation')),
    });
    const loop = await setup(
      [
        click(),
        away(),
        call('set', { target: { ref: 'a3' }, value: 'AB123456' }, 's'),
        click('c2'),
        away('n2'),
        finish('partial'),
      ],
      layer,
    );
    await loop.run();
    const tools = layer.calls.map(c => c.tool).filter(t => t !== 'snapshot');
    // The first try to leave was held; after a clean action on the site, leaving is the agent's choice again.
    expect(tools).toEqual(['click', 'set', 'click', 'navigate']);
  });
});

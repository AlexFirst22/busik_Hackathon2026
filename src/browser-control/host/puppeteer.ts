import { connect, ExtensionTransport } from 'puppeteer-core/internal/puppeteer-core-browser.js';
import type { KeyInput, PageEvent, ProtocolType } from 'puppeteer-core/internal/puppeteer-core-browser.js';
import type { Browser } from 'puppeteer-core/internal/api/Browser.js';
import type { Frame } from 'puppeteer-core/internal/api/Frame.js';
import type { Page } from 'puppeteer-core/internal/api/Page.js';
import { _keyDefinitions } from 'puppeteer-core/internal/common/USKeyboardLayout.js';

export type { Browser, Frame, KeyInput, Page, PageEvent };

export function isKnownKey(key: string): key is KeyInput {
  return Object.prototype.hasOwnProperty.call(_keyDefinitions, key);
}

export interface PuppeteerConnection {
  tabId: number;
  browser: Browser;
  page: Page;
}

export async function connectTab(tabId: number): Promise<PuppeteerConnection> {
  const transport = await ExtensionTransport.connectTab(tabId);
  let browser: Browser | undefined;
  try {
    browser = await connect({ transport, defaultViewport: null, protocol: 'cdp' as ProtocolType });
    const [page] = await browser.pages();
    if (!page) throw new Error(`No page target for tab ${tabId}`);
    return { tabId, browser, page };
  } catch (error) {
    if (browser) await browser.disconnect().catch(() => transport.close());
    else transport.close();
    throw error;
  }
}

export async function disconnectTab(connection: PuppeteerConnection): Promise<void> {
  await connection.browser.disconnect();
}

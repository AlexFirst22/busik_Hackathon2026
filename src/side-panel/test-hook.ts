export function installTestHook(tabId: number, target: 'panel' | 'options' = 'panel'): void {
  if (!import.meta.env.WXT_AUTORUN_URL) return;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.nbTest !== target || (target === 'panel' && message.tabId !== tabId)) return;
    const input = document.querySelector<HTMLTextAreaElement>('#nb-composer-input');
    switch (message.op) {
      case 'type-send': {
        if (!input) return sendResponse({ ok: false, error: 'no composer' });
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
        setter.call(input, message.text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        setTimeout(() => {
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          sendResponse({ ok: true });
        }, 50);
        return true;
      }
      case 'click': {
        const button = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
          b =>
            b.getAttribute('aria-label') === message.label ||
            b.innerText
              .trim()
              .split('\n')
              .some(line => line.trim() === message.label),
        );
        if (message.scroll) button?.scrollIntoView({ block: 'nearest' });
        button?.click();
        return sendResponse({ ok: !!button });
      }
      case 'fill': {
        const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${message.label}"]`);
        if (!field) return sendResponse({ ok: false });
        const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, message.text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        if (message.submit) field.form?.requestSubmit();
        return sendResponse({ ok: true });
      }
      case 'field': {
        const field = document.querySelector<HTMLInputElement>(`input[aria-label="${message.label}"]`);
        return sendResponse({
          ok: !!field,
          ...(field
            ? { type: field.type, readOnly: field.readOnly, value: field.value, placeholder: field.placeholder }
            : {}),
        });
      }
      case 'drop-files': {
        const transfer = new DataTransfer();
        for (const f of message.files as Array<{ name: string; type: string; text?: string; base64?: string }>) {
          const body = f.base64 ? Uint8Array.from(atob(f.base64), c => c.charCodeAt(0)) : (f.text ?? '');
          transfer.items.add(new File([body], f.name, { type: f.type }));
        }
        input?.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
        return sendResponse({ ok: !!input });
      }
      case 'toggle': {
        const box = [...document.querySelectorAll('label')]
          .find(l => l.innerText.trim().startsWith(message.label))
          ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
        box?.click();
        return sendResponse({ ok: !!box });
      }
      case 'select': {
        const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${message.label}"]`);
        const menu = document.querySelector<HTMLButtonElement>(
          `button[aria-haspopup="menu"][data-label="${message.label}"]`,
        );
        if (!select && menu) {
          if (menu.getAttribute('aria-expanded') !== 'true') menu.click();
          setTimeout(() => {
            const item = document.querySelector<HTMLElement>(
              `[role="menuitemradio"][data-value="${message.value}"], [role="radio"][data-value="${message.value}"]`,
            );
            item?.click();
            sendResponse({ ok: !!item });
          }, 50);
          return true;
        }
        if (!select) return sendResponse({ ok: false });
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, message.value);
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return sendResponse({ ok: true });
      }
      case 'key': {
        const target = (document.activeElement as HTMLElement | null) ?? document.body;
        target.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: message.key,
            ctrlKey: !!message.ctrl,
            metaKey: !!message.meta,
            shiftKey: !!message.shift,
            bubbles: true,
            cancelable: true,
          }),
        );
        return sendResponse({ ok: true, focused: document.activeElement?.id ?? '' });
      }
      case 'layout': {
        const reducedMotion = [...document.styleSheets].some(sheet => {
          try {
            return [...sheet.cssRules].some(
              rule => rule instanceof CSSMediaRule && rule.conditionText.includes('prefers-reduced-motion'),
            );
          } catch {
            return false;
          }
        });
        return sendResponse({
          ok: true,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          innerWidth: window.innerWidth,
          reducedMotion,
          live: document.querySelector('[aria-live]')?.textContent ?? null,
          mode: document.querySelector<HTMLElement>('button[data-label="Mode"]')?.dataset.value ?? null,
          composerHeight:
            document.querySelector('#nb-composer-input')?.parentElement?.getBoundingClientRect().height ?? null,
          tabChips: [...document.querySelectorAll<HTMLElement>('[data-role="tab-chips"] > li')].map(li => ({
            text: li.innerText,
            height: li.getBoundingClientRect().height,
          })),
        });
      }
      case 'read':
        return sendResponse({
          ok: true,
          title: document.querySelector('header h1')?.textContent ?? '',
          transcript: document.querySelector<HTMLElement>('[data-role="transcript"]')?.innerText ?? '',
          status: document.querySelector('[role="status"]')?.textContent ?? '',
          body: document.body.innerText,
          dialog: document.querySelector<HTMLElement>('[role="dialog"]')?.innerText ?? '',
          input: input?.value ?? '',
          inputDisabled: input?.disabled ?? null,
          activityImages: document.querySelectorAll('[data-role="activity"] img').length,
          chipImages: document.querySelectorAll('[data-role="chips"] img').length,
          buttons: [...document.querySelectorAll('button[aria-label]')].map(b => b.getAttribute('aria-label')),
          menu: (() => {
            const r = document.querySelector('[role="menu"]')?.getBoundingClientRect();
            const pills = [...document.querySelectorAll('[role="radio"]')].map(p => p.getBoundingClientRect().right);
            return r
              ? {
                  left: r.left,
                  right: Math.max(r.right, ...pills),
                  width: window.innerWidth,
                  top: r.top,
                  bottom: r.bottom,
                  height: window.innerHeight,
                }
              : null;
          })(),
          pills: [...document.querySelectorAll<HTMLElement>('[role="radio"]')].map(
            b => `${b.dataset.value}${b.getAttribute('aria-checked') === 'true' ? '*' : ''}`,
          ),
          disabled: [...document.querySelectorAll<HTMLElement>('button:disabled')].map(
            b => b.getAttribute('aria-label') ?? b.innerText,
          ),
        });
    }
  });
}

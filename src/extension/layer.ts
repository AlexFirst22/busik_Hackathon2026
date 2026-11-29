import { createChromeController } from '@src/browser-control';
import type {
  AskAnswer,
  AskRequest,
  ConfirmAnswer,
  ConfirmRequest,
  Controller,
  UserPrompt,
} from '@src/browser-control';

export interface PromptRoute {
  owns(tabId: number): boolean;
  prompt: UserPrompt;
}

const routes: PromptRoute[] = [];
let fallback: UserPrompt | null = null;

export function addPromptRoute(route: PromptRoute): void {
  routes.push(route);
}

export function setFallbackPrompt(prompt: UserPrompt): void {
  fallback = prompt;
}

function pick(tabId: number): UserPrompt {
  const route = routes.find(r => r.owns(tabId));
  if (route) return route.prompt;
  if (fallback) return fallback;
  return {
    confirm: async () => 'decline',
    ask: async () => ({ outcome: 'cancel' }),
  };
}

const routedPrompt: UserPrompt = {
  confirm: (request: ConfirmRequest, signal: AbortSignal): Promise<ConfirmAnswer> =>
    pick(request.tabId).confirm(request, signal),
  ask: (request: AskRequest, signal: AbortSignal): Promise<AskAnswer> => pick(request.tabId).ask(request, signal),
};

export const controllerReady: Promise<Controller> = createChromeController({ prompt: routedPrompt }).then(c => {
  console.info('[layer] controller ready, epoch', c.epoch.prefix, c.epoch.persisted ? '' : '(not persisted)');
  return c;
});

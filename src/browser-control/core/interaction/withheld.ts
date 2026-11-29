import type { TabState } from '../controller';

const BLOCK_MS = 4_000;

export async function sendWithheld(
  tab: TabState,
  kind: 'pointer' | 'text',
  send: () => Promise<unknown>,
): Promise<boolean> {
  const { attachment, probe } = tab;
  if (!attachment || !probe) return false;
  const frames = await attachment.topology.frames();
  const armed = await Promise.all(
    frames.map(f =>
      probe.callGlobal(f, 'armBlockGuard', kind, BLOCK_MS).then(
        () => true,
        () => false,
      ),
    ),
  );
  try {
    if (!armed.every(Boolean)) return false;
    await send();
    return true;
  } finally {
    await Promise.all(frames.map(f => probe.callGlobal(f, 'disarm').catch(() => undefined)));
  }
}

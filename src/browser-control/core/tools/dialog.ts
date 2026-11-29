import { LayerError } from '../../protocol/errors';
import type { HandleDialogArgs } from '../../protocol/schemas';
import type { ToolContext, ToolOutcome } from '../controller';
import { withPageState } from './navigate';
import { dialogDetail } from '../text';
import { siteOf } from '../site';
import type { UserStepDetails } from '../../protocol/results';

export async function handleDialog(ctx: ToolContext, args: HandleDialogArgs): Promise<ToolOutcome> {
  const tab = ctx.tab();
  const dialog = tab.dialog;
  if (!dialog && tab.fileChooser) {
    if (args.accept) {
      throw new LayerError(
        'INVALID_ARGUMENT',
        'A file chooser is open: answer it with upload, or dismiss it with accept false.',
      );
    }
    tab.fileChooser = null;
    tab.pending = tab.pending.filter(m => m.kind !== 'file-chooser');
    return { lines: ['handle_dialog · the file chooser was dismissed; no file was chosen'] };
  }
  if (!dialog) throw new LayerError('INVALID_ARGUMENT', 'No JavaScript dialog is open on this tab');
  if (ctx.session.handover && args.accept && dialog.type === 'prompt') {
    const tabUrl = (await ctx.controller.host.tabs.get(tab.tabId))?.url ?? '';
    throw new LayerError(
      'USER_STEP',
      `The page asks for an answer in a prompt dialog (${dialogDetail(dialog)}). Answering it is the user's step: nothing was sent.${dialog.hasBrowserHandler ? '' : ' Chrome cannot show this dialog to the user.'}`,
      {
        details: {
          reason: 'prompt',
          target: dialogDetail(dialog),
          site: siteOf(tabUrl),
          hasBrowserHandler: dialog.hasBrowserHandler,
        } satisfies UserStepDetails,
      },
    );
  }
  const attachment = await ctx.attach();
  const closed = new Promise<void>(resolve => {
    const off = attachment.cdp.on('Page.javascriptDialogClosed', () => {
      off();
      resolve();
    });
    setTimeout(resolve, 2_000);
  });
  tab.actionSeq++;
  await attachment.cdp.send(dialog.sessionId, 'Page.handleJavaScriptDialog', {
    accept: args.accept,
    ...(args.promptText !== undefined ? { promptText: args.promptText } : {}),
  });
  await closed;
  const released = tab.released;
  tab.released = null;
  const withheld = await Promise.race([released, new Promise<undefined>(resolve => setTimeout(resolve, 2_000))]);
  await new Promise(resolve => setTimeout(resolve, 100));
  return withPageState(ctx, args.observe, {
    data: { type: dialog.type, message: dialog.message, accepted: args.accept },
    lines: [`handle_dialog · ${args.accept ? 'accepted' : 'dismissed'} ${dialogDetail(dialog)}`],
    notices: withheld ? [withheld] : [],
  });
}

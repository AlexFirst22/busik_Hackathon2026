import { LayerError } from '../../protocol/errors';
import type { GuardReport, GuardStep } from '../../probe';
import type { ToolContext } from '../controller';
import type { FrameRecord, PagePort } from '../ports';
import type { DialogInfo } from './pointer';
import { watchDialog } from './pointer';
import { releaseActivates } from './keys';
import { sendWithheld } from './withheld';
import { quote } from '../text';

const LIFETIME_MS = 4_000;
const AWAY_RENEW_MS = 2_000;

export interface GuardedElement {
  frame: FrameRecord;
  objectId?: string;
  backendNodeId?: number;
  description: string;
}

export interface KeyGuardOptions {
  progress: (arrived: number, sent: number) => string;
  delivered: boolean;
}

export class KeyGuard {
  #sent = 0;
  #arrived = 0;
  #accepted = 0;
  #acceptedSeen = 0;
  #awayRenewed = performance.now();
  #dialog: DialogInfo | undefined;
  #outstanding: Promise<void> | undefined;

  private constructor(
    private readonly ctx: ToolContext,
    private readonly target: GuardedElement,
    private readonly away: FrameRecord[],
    private readonly options: KeyGuardOptions,
    private readonly watch: ReturnType<typeof watchDialog>,
  ) {}

  static async arm(ctx: ToolContext, target: GuardedElement, options: KeyGuardOptions): Promise<KeyGuard> {
    const { cdp, topology } = await ctx.attach();
    const probe = ctx.tab().probe!;
    if (target.objectId) await probe.call(target.frame, target.objectId, 'armGuard', 'text', LIFETIME_MS);
    else await probe.callGlobal(target.frame, 'armDocumentGuard', LIFETIME_MS);
    const others = (await topology.frames()).filter(f => f.frameId !== target.frame.frameId);
    const armed = await Promise.all(
      others.map(f =>
        probe.callGlobal(f, 'armAwayGuard', LIFETIME_MS).then(
          () => f,
          () => null,
        ),
      ),
    );
    return new KeyGuard(
      ctx,
      target,
      armed.filter((f): f is FrameRecord => !!f),
      options,
      watchDialog(cdp),
    );
  }

  #fail(why: string, details?: unknown): never {
    throw new LayerError(
      'INTERCEPTED',
      `The input for ${this.target.description} was cancelled: ${why}. ${this.options.progress(this.#arrived, this.#sent)}`,
      { delivered: this.options.delivered || this.#acceptedSeen > 0, details },
    );
  }

  async #check(final: boolean): Promise<void> {
    const probe = this.ctx.tab().probe!;
    const step = await probe.callGlobal<GuardStep>(this.target.frame, 'stepGuard', LIFETIME_MS);
    this.#acceptedSeen = step.accepted ?? 0;
    if (step.verdict === 'cancelled') this.#fail(`focus was on ${quote(step.hit, 80)}`, step);
    if (this.#sent > this.#arrived) {
      if ((step.accepted ?? 0) <= this.#accepted)
        this.#fail(
          `the last key did not arrive at it (focus was on ${step.focus ? quote(step.focus, 80) : 'another document'})`,
          step,
        );
      this.#arrived = this.#sent;
      this.#accepted = step.accepted ?? 0;
    }
    if (final) return;
    if (!step.armed) this.#fail('the guard lapsed before the next key could be sent', step);
    if (!step.focusOk) this.#fail(`focus was on ${quote(step.focus, 80)}`, step);
    if (performance.now() - this.#awayRenewed > AWAY_RENEW_MS) {
      this.#awayRenewed = performance.now();
      await Promise.all(this.away.map(f => probe.callGlobal(f, 'renewGuard', LIFETIME_MS).catch(() => undefined)));
    }
  }

  async unit(send: () => Promise<void>): Promise<DialogInfo | undefined> {
    await this.#check(false);
    this.#sent++;
    return this.#race(send);
  }

  async release(send: () => Promise<void>): Promise<DialogInfo | undefined> {
    if (this.#dialog) return this.#dialog;
    return this.#race(send);
  }

  async #race(send: () => Promise<void>): Promise<DialogInfo | undefined> {
    const sending = send();
    sending.catch(() => undefined);
    const dialog = await Promise.race([sending.then(() => undefined), this.watch.opened]);
    if (dialog) {
      this.#dialog = dialog;
      this.#outstanding = sending;
    }
    return dialog;
  }

  get dialog(): DialogInfo | undefined {
    return this.#dialog;
  }

  get outstanding(): Promise<void> | undefined {
    return this.#outstanding;
  }

  async finish(): Promise<void> {
    if (this.#dialog) return;
    const probe = this.ctx.tab().probe!;
    try {
      await this.#check(true);
    } catch (error) {
      if (error instanceof LayerError) throw error;
      return;
    }
    const reports = await Promise.all(
      this.away.map(f =>
        probe.callGlobal<GuardReport>(f, 'readGuard').then(
          report => ({ frame: f, report }),
          () => null,
        ),
      ),
    );
    const hit = reports.find(r => r?.report.verdict === 'cancelled');
    if (hit)
      this.#fail(
        `a key arrived in another frame, at ${quote(hit.report.hit, 80)} in ${quote(hit.frame.url)}`,
        hit.report,
      );
  }

  async disarm(): Promise<void> {
    this.watch.dispose();
    const probe = this.ctx.tab().probe!;
    const all = [this.target.frame, ...this.away].map(f => probe.callGlobal(f, 'disarm').catch(() => undefined));
    if (!this.#dialog) await Promise.all(all);
  }
}

export class KeyPresser {
  #down: string[] = [];

  constructor(
    private readonly ctx: ToolContext,
    private readonly guard: KeyGuard,
    private readonly port: PagePort,
    private readonly judgeRelease?: (key: string) => Promise<void>,
  ) {}

  async down(key: string): Promise<DialogInfo | undefined> {
    const dialog = await this.guard.unit(() => this.port.keyDown(key));
    this.#down.push(key);
    if (dialog) this.#releaseLater();
    return dialog;
  }

  async up(key: string): Promise<DialogInfo | undefined> {
    if (this.guard.dialog) return this.guard.dialog;
    if (releaseActivates(key)) await this.judgeRelease?.(key);
    const dialog = await this.guard.release(() => this.port.keyUp(key));
    this.#down = this.#down.filter(k => k !== key);
    if (dialog) this.#releaseLater();
    return dialog;
  }

  async unit(send: () => Promise<void>): Promise<DialogInfo | undefined> {
    return this.guard.unit(send);
  }

  async press(key: string): Promise<DialogInfo | undefined> {
    return (await this.down(key)) ?? this.up(key);
  }

  async type(char: string): Promise<DialogInfo | undefined> {
    if (this.port.isKey(char)) return this.press(char);
    return this.guard.unit(() => this.port.insertCharacter(char));
  }

  async releaseAll(): Promise<void> {
    if (this.guard.dialog) return;
    const keys = [...this.#down].reverse();
    this.#down = [];
    await this.#release(keys, false);
  }

  #releaseLater(): void {
    const keys = [...this.#down].reverse();
    this.#down = [];
    if (!keys.length) return;
    const outstanding = this.guard.outstanding;
    this.ctx.tab().pendingRelease = async () => {
      await outstanding?.catch(() => undefined);
      return this.#release(keys, true);
    };
  }

  async #release(keys: string[], judged: boolean): Promise<string | undefined> {
    let note: string | undefined;
    for (const key of keys) {
      const up = () => this.port.keyUp(key);
      if (!releaseActivates(key)) {
        await up().catch(() => undefined);
        continue;
      }
      if (judged) {
        try {
          await this.judgeRelease?.(key);
          await up().catch(() => undefined);
          continue;
        } catch (error) {
          note = `${key} was not released to the page after the dialog: ${error instanceof Error ? error.message : error}`;
        }
      }
      await sendWithheld(this.ctx.tab(), 'text', up).catch(() => false);
    }
    return note;
  }
}

// The task view, in place of the chat's history: the user's latest task, its steps (PlanCard), what the agent is doing
// right now, and once it stops, the outcome with its summary. Earlier messages stay in the conversation's record (Recent
// tasks), not on screen. Page and model strings are text nodes or sanitised Markdown.
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { DisplayEntry, ToolRow } from '@src/ui/protocol';
import { t } from '@src/ui/i18n';
import type { MessageKey } from '@src/ui/i18n';
import { CalendarIcon, FileIcon } from '@src/ui/icons';
import { Mascot, WalkingMascot } from '@src/ui/mascot';
import { Markdown } from './Markdown';
import { Activity, elapsed, phaseOf, useNow } from './Activity';
import type { Phase } from './Activity';
import { activityLine } from './activity-label';
import { CopyButton, noticeText, SavedFile } from './Transcript';
import { latestTask } from '@src/ui/task';
import type { Outcome, Source } from '@src/ui/task';

const PHASES: Record<Phase, MessageKey> = {
  thinking: 'panel.thinking',
  working: 'activity.working',
  waiting: 'activity.waiting',
};

/** How many of the latest actions the live block lists under the current one. */
const RECENT = 4;

export function TaskView({
  entries,
  streaming,
  live,
  plan,
  retry,
}: {
  entries: DisplayEntry[];
  streaming: { id: string; text: string } | null;
  /** Set while the run works: whether it waits for the user's answer. */
  live?: { waiting: boolean };
  /** The steps, drawn under the task. */
  plan?: ReactNode;
  /** Runs the task again after an error; none while a run works. */
  retry?: () => void;
}) {
  const task = latestTask(entries, streaming);
  const scroller = useRef<HTMLDivElement>(null);
  const finished = !live && !!task.result;
  // The outcome scrolls into view when it arrives.
  useEffect(() => {
    if (finished) scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [finished]);
  const error = task.notices.findLast(n => n.tone === 'error');
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex flex-col gap-3 p-3 text-sm" data-role="transcript">
        {task.request ? <Request text={task.request.text} /> : null}
        {plan}
        {live ? (
          <NowDoing rows={task.rows} narration={task.narration} start={task.start} waiting={live.waiting} />
        ) : task.rows.length ? (
          <div className="px-1 text-xs">
            <Activity rows={task.rows} start={task.start} end={task.end} />
          </div>
        ) : null}
        {task.downloads.map(d => (
          <SavedFile key={d.id} name={d.name} downloadId={d.downloadId} bytes={d.bytes} />
        ))}
        {!live && task.result ? (
          <Result
            outcome={task.result.outcome}
            text={task.result.text}
            sources={task.sources}
            evidence={task.evidence}
            dates={task.dates.length}
            files={task.downloads.length}
          />
        ) : null}
        {!live
          ? task.notices.map(n => (
              <p
                key={n.id}
                className={`px-1 text-xs ${n.tone === 'error' ? 'text-nb-danger-text' : n.tone === 'warn' ? 'text-nb-warning-text' : 'text-nb-muted'}`}>
                {noticeText(n.text)}
                {n === error && retry ? (
                  <button type="button" className="ml-2 underline" onClick={retry}>
                    {t('msg.retry')}
                  </button>
                ) : null}
              </p>
            ))
          : null}
      </div>
    </div>
  );
}

/** The user's task, in one or two lines; the whole text on hover. */
function Request({ text }: { text: string }) {
  return (
    <div className="px-1" data-role="task">
      <p className="text-[11px] font-medium uppercase tracking-wide text-nb-muted">{t('task.request')}</p>
      <p className="line-clamp-2 whitespace-pre-wrap break-words text-nb-fg" title={text}>
        {text}
      </p>
    </div>
  );
}

/** What the agent is doing now: the phase with its time, the current action, the last few before it, its words. */
function NowDoing({
  rows,
  narration,
  start,
  waiting,
}: {
  rows: ToolRow[];
  narration?: string;
  start: number;
  waiting: boolean;
}) {
  const now = useNow(true);
  const phase = phaseOf(rows, waiting);
  const current = rows.findLast(r => r.status === 'running' || r.status === 'waiting');
  const before = rows.filter(r => r !== current).slice(-RECENT);
  return (
    <section
      aria-label={t('task.now')}
      aria-live="polite"
      className="flex flex-col gap-2 rounded-2xl border border-nb-border bg-nb-bg p-3 shadow-soft"
      data-role="activity">
      <div className="flex items-center gap-2 text-nb-muted">
        <span className="font-medium text-nb-fg">{t(PHASES[phase])}</span>
        <span className="ml-auto text-xs tabular-nums">{elapsed(now - start)}</span>
      </div>
      {/* The logo's character walks while the agent thinks and works; it waits standing when the agent waits for you. */}
      {phase === 'waiting' ? (
        <div className="flex justify-center">
          <Mascot size={44} walking={false} />
        </div>
      ) : (
        <WalkingMascot />
      )}
      {current ? <p className="break-words font-medium text-nb-fg">{activityLine(current).label}</p> : null}
      {narration ? (
        <p className="line-clamp-3 whitespace-pre-wrap break-words text-xs text-nb-muted">{plainText(narration)}</p>
      ) : null}
      {before.length ? (
        <ul className="flex flex-col gap-0.5 border-t border-nb-border pt-2 text-xs">
          {before.map(r => (
            <li key={r.toolCallId} className="flex items-start gap-1.5 text-nb-muted">
              <span
                aria-hidden
                className={`w-3 shrink-0 text-center font-semibold ${r.status === 'failed' ? 'text-nb-danger-text' : 'text-nb-positive-strong'}`}>
                {r.status === 'failed' ? '✗' : r.status === 'skipped' ? '–' : '✓'}
              </span>
              <span className="min-w-0 flex-1 break-words">{activityLine(r).label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Markdown marks out of a short line of the agent's words. */
function plainText(text: string): string {
  return text
    .replace(/[*_`#>]+/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim();
}

const TONES: Record<Outcome, { box: string; badge: string; title: MessageKey }> = {
  success: {
    box: 'border-nb-positive bg-nb-positive-faint',
    badge: 'bg-nb-positive text-white',
    title: 'task.success',
  },
  partial: {
    box: 'border-nb-warning-soft bg-nb-warning-faint',
    badge: 'bg-nb-warning-soft text-nb-warning-text',
    title: 'task.partial',
  },
  failed: {
    box: 'border-nb-danger-soft bg-nb-danger-faint',
    badge: 'bg-nb-danger-soft text-nb-danger-text',
    title: 'task.failed',
  },
  answer: { box: 'border-nb-border bg-nb-bg', badge: '', title: 'task.answer' },
};

/** The outcome of the task: whether it succeeded, and the agent's summary of what was done and what comes next. */
function Result({
  outcome,
  text,
  sources = [],
  evidence,
  dates = 0,
  files = 0,
}: {
  outcome: Outcome;
  text: string;
  /** The pages the task worked on, official ones first. */
  sources?: Source[];
  /** The text from the page that proved the result. */
  evidence?: string;
  dates?: number;
  files?: number;
}) {
  const tone = TONES[outcome];
  return (
    <section
      role="status"
      aria-label={t('task.result')}
      className={`flex flex-col gap-2 rounded-2xl border p-4 shadow-soft ${tone.box}`}
      data-role="assistant">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold tracking-tight text-nb-fg">{t('task.result')}</h2>
        {tone.badge ? (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone.badge}`}>{t(tone.title)}</span>
        ) : null}
        <span className="ml-auto">{text ? <CopyButton text={text} /> : null}</span>
      </div>
      {text ? (
        <div className="nb-answer">
          <Markdown text={text} />
        </div>
      ) : (
        <p className="text-xs text-nb-muted">{t('task.noSummary')}</p>
      )}
      {evidence ? (
        <blockquote className="border-l-2 border-nb-positive pl-2.5 text-xs italic text-nb-muted">
          «{evidence}»
        </blockquote>
      ) : null}
      {sources.length ? (
        <div className="flex flex-col gap-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-nb-muted">{t('task.sources')}</p>
          <ul className="flex flex-col gap-0.5 text-xs">
            {sources.map(s => (
              <li key={s.site} className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-label={s.official ? t('task.official') : undefined}
                  title={s.official ? t('task.official') : undefined}
                  className={`flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] ${s.official ? 'bg-nb-positive text-white' : 'bg-nb-surface text-nb-muted'}`}>
                  {s.official ? '✓' : '·'}
                </span>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 font-medium text-nb-link hover:underline">
                  {s.site}
                </a>
                {s.title ? <span className="truncate text-nb-muted">{s.title}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {dates || files ? (
        <div className="flex items-center gap-3 border-t border-nb-border/60 pt-2 text-xs text-nb-muted">
          {dates ? (
            <span className="inline-flex items-center gap-1">
              <CalendarIcon size={13} /> {t('task.datesAdded', { count: dates })}
            </span>
          ) : null}
          {files ? (
            <span className="inline-flex items-center gap-1">
              <FileIcon size={13} /> {t('task.filesSaved', { count: files })}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

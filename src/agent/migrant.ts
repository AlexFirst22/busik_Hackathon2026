// Migra Perun's own tools. `plan_steps` splits the user's goal into stages the panel shows, with their state;
// `request_fields` asks the user for the data of one stage in a form under that stage, offering what the local profile
// holds and asking before anything is kept. Both are checked here; the worker runs them (src/extension/run-manager.ts).
import { FIELD_KEY, isCardField, isSecretField } from '@src/store/profile';
import type { FieldType, FormField, PlanStep, StepStatus } from '@src/store/types';
import type { AgentTool } from './tools';

export type { FieldType, FormField, PlanStep, StepStatus };

/** A plan as it is stored (a `ui` entry of kind `plan`) and drawn. */
export interface PlanData {
  /** One plan per run: later calls of the run replace it in place. */
  planId: string;
  goal: string;
  steps: PlanStep[];
  /** Set when the run finished: every step is done and the task succeeded. */
  finished?: 'success';
  summary?: string;
}

export interface FormRequest {
  /** The 1-based number of the plan step the form belongs to. */
  step: number;
  title: string;
  fields: FormField[];
}

const STATUSES: StepStatus[] = ['pending', 'active', 'done', 'failed'];
const TYPES: FieldType[] = ['text', 'email', 'tel', 'date', 'number', 'textarea', 'select', 'password', 'code'];

/** Field types whose values stay hidden from the model. */
export const SECRET_TYPES: readonly FieldType[] = ['password', 'code'];
export const MAX_STEPS = 12;
export const MAX_FIELDS = 15;

export const PLAN_TOOL: AgentTool = {
  name: 'plan_steps',
  source: 'agent',
  group: 'working',
  description:
    "Show the user the steps of their goal and each step's state. Call it first, then again with the whole list whenever a step's state changes.",
  parameters: {
    type: 'object',
    properties: {
      goal: { type: 'string', description: 'The goal, one short sentence' },
      steps: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_STEPS,
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'A few words' },
            status: { type: 'string', enum: STATUSES },
            note: { type: 'string', description: 'Optional short line' },
          },
          required: ['title', 'status'],
          additionalProperties: false,
        },
      },
    },
    required: ['goal', 'steps'],
    additionalProperties: false,
  },
};

export const FIELDS_TOOL: AgentTool = {
  name: 'request_fields',
  source: 'agent',
  group: 'working',
  description:
    "Ask the user for a step's data in one form under that step. Saved values are offered; passwords and codes (type password or code) come back as placeholders. Never card details.",
  parameters: {
    type: 'object',
    properties: {
      step: { type: 'integer', minimum: 1, description: 'The plan step, from 1' },
      title: { type: 'string', description: 'What the data is for' },
      fields: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_FIELDS,
        items: {
          type: 'object',
          properties: {
            key: {
              type: 'string',
              description: 'snake_case, the same for the same data: full_name, email, phone…',
            },
            label: { type: 'string', description: "The label, in the user's language" },
            type: { type: 'string', enum: TYPES },
            required: { type: 'boolean' },
            options: { type: 'array', items: { type: 'string' }, description: 'Choices of a select' },
            hint: { type: 'string', description: 'Optional example' },
            value: { type: 'string', description: 'Known from About the user' },
          },
          required: ['key', 'label'],
          additionalProperties: false,
        },
      },
    },
    required: ['step', 'title', 'fields'],
    additionalProperties: false,
  },
};

export const EMAIL_CODE_TOOL: AgentTool = {
  name: 'email_code',
  source: 'agent',
  group: 'working',
  description:
    "Only when the page says the code went to the user's e-mail (not SMS): with the user's yes, take it from their Gmail. Gives a placeholder for the code's field.",
  parameters: {
    type: 'object',
    properties: {
      from: {
        type: 'string',
        description: "Optional sender, when not the site's domain",
      },
      key: { type: 'string', description: 'Optional key, default email_code' },
    },
    additionalProperties: false,
  },
};

export const ADD_EVENT_TOOL: AgentTool = {
  name: 'add_event',
  source: 'agent',
  group: 'working',
  description: 'Add a date the user must keep to their deadlines.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      date: { type: 'string', description: 'YYYY-MM-DD' },
      time: { type: 'string', description: 'HH:MM' },
      place: { type: 'string' },
    },
    required: ['title', 'date'],
    additionalProperties: false,
  },
};

export const MIGRANT_TOOLS = [PLAN_TOOL, FIELDS_TOOL, EMAIL_CODE_TOOL, ADD_EVENT_TOOL];

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** A text of several paragraphs: spaces within a line made single, at most one empty line between paragraphs. */
const paragraphs = (v: unknown, max: number) =>
  typeof v === 'string'
    ? v
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, max)
    : '';

/** Checks a `plan_steps` call; at most one step is active (the first one named so). */
export function checkPlan(
  args: Record<string, unknown>,
): { ok: true; goal: string; steps: PlanStep[] } | { ok: false; reason: string } {
  const goal = text(args.goal, 200);
  if (!goal) return { ok: false, reason: 'goal must be a short sentence.' };
  if (!Array.isArray(args.steps) || !args.steps.length)
    return { ok: false, reason: 'steps must list at least one step.' };
  if (args.steps.length > MAX_STEPS) return { ok: false, reason: `at most ${MAX_STEPS} steps.` };
  let active = false;
  const steps: PlanStep[] = [];
  for (const raw of args.steps as Array<Record<string, unknown>>) {
    const title = text(raw?.title, 120);
    if (!title) return { ok: false, reason: 'every step needs a title.' };
    let status: StepStatus = STATUSES.includes(raw.status as StepStatus) ? (raw.status as StepStatus) : 'pending';
    if (status === 'active') {
      if (active) status = 'pending';
      active = true;
    }
    const note = text(raw.note, 200);
    steps.push({ title, status, ...(note ? { note } : {}) });
  }
  return { ok: true, goal, steps };
}

/** Checks a `request_fields` call; a field that asks for a secret is refused, with the reason for the model. */
export function checkForm(
  args: Record<string, unknown>,
): { ok: true; form: FormRequest } | { ok: false; reason: string } {
  const step = Number(args.step);
  if (!Number.isInteger(step) || step < 1)
    return { ok: false, reason: 'step must be the number of a plan step, from 1.' };
  const title = text(args.title, 160);
  if (!title) return { ok: false, reason: 'title must say what the data is for.' };
  if (!Array.isArray(args.fields) || !args.fields.length)
    return { ok: false, reason: 'fields must list at least one field.' };
  if (args.fields.length > MAX_FIELDS) return { ok: false, reason: `at most ${MAX_FIELDS} fields.` };
  const fields: FormField[] = [];
  const seen = new Set<string>();
  for (const raw of args.fields as Array<Record<string, unknown>>) {
    const key = text(raw?.key, 40).toLowerCase();
    const label = text(raw?.label, 80);
    if (!FIELD_KEY.test(key)) return { ok: false, reason: `the key "${key}" must be snake_case, such as full_name.` };
    if (!label) return { ok: false, reason: `the field ${key} needs a label.` };
    if (seen.has(key)) return { ok: false, reason: `the key ${key} is used twice.` };
    if (isCardField(key, label)) {
      return {
        ok: false,
        reason: `${key} asks for card details. Card numbers and security codes are never asked: paying is the user's step on the page.`,
      };
    }
    seen.add(key);
    const asked = TYPES.includes(raw.type as FieldType) ? (raw.type as FieldType) : 'text';
    // A password or code field is always a secret, whatever type the model gave it.
    const type: FieldType = SECRET_TYPES.includes(asked) ? asked : isSecretField(key, label) ? 'password' : asked;
    const options = Array.isArray(raw.options)
      ? raw.options
          .map(o => text(o, 80))
          .filter(Boolean)
          .slice(0, 30)
      : [];
    const hint = text(raw.hint, 160);
    // A known value is offered for the user to check; never for a password or a code.
    // A textarea's draft is a whole text (a project's description), paragraphs kept; other values are short.
    const known = SECRET_TYPES.includes(type)
      ? ''
      : type === 'textarea'
        ? paragraphs(raw.value, 5000)
        : text(raw.value, 300);
    fields.push({
      key,
      label,
      type: type === 'select' && !options.length ? 'text' : type,
      required: SECRET_TYPES.includes(type) || raw.required !== false,
      ...(type === 'select' && options.length ? { options } : {}),
      ...(hint ? { hint } : {}),
      ...(known ? { known } : {}),
    });
  }
  return { ok: true, form: { step, title, fields } };
}

/** A plan's line for the model after a `plan_steps` call. */
export function planLine(steps: PlanStep[]): string {
  const active = steps.findIndex(s => s.status === 'active');
  const done = steps.filter(s => s.status === 'done').length;
  return `plan_steps · ${steps.length} steps shown to the user, ${done} done${active >= 0 ? `, step ${active + 1} active` : ''}.`;
}

/** Every step done, for a run that finished well. */
export function finishPlan(plan: PlanData, summary?: string): PlanData {
  return {
    ...plan,
    steps: plan.steps.map(s => ({ ...s, status: 'done' as const })),
    finished: 'success',
    ...(summary ? { summary: summary.slice(0, 400) } : {}),
  };
}

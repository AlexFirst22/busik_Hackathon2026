import { describe, expect, it } from 'vitest';
import { checkForm, checkPlan, finishPlan, planLine } from '../migrant';
import { toDisplay } from '../display';
import { isSecretField } from '@src/store/profile';
import type { Entry } from '@src/store/types';

describe('plan_steps', () => {
  it('keeps one active step and trims the text', () => {
    const r = checkPlan({
      goal: '  Работа через profesia.sk ',
      steps: [
        { title: 'Открыть сайт', status: 'done' },
        { title: 'Регистрация', status: 'active' },
        { title: 'Вход', status: 'active' },
        { title: 'Резюме', status: 'whatever' },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.goal).toBe('Работа через profesia.sk');
    expect(r.steps.map(s => s.status)).toEqual(['done', 'active', 'pending', 'pending']);
    expect(planLine(r.steps)).toBe('plan_steps · 4 steps shown to the user, 1 done, step 2 active.');
  });

  it('refuses a plan without steps', () => {
    expect(checkPlan({ goal: 'x', steps: [] }).ok).toBe(false);
  });

  it('finishing ticks every step', () => {
    const plan = finishPlan({ planId: 'p', goal: 'g', steps: [{ title: 'a', status: 'active' }] }, 'Готово');
    expect(plan.steps[0].status).toBe('done');
    expect(plan.finished).toBe('success');
  });
});

describe('request_fields', () => {
  it('takes snake_case keys, defaults to required text', () => {
    const r = checkForm({
      step: 2,
      title: 'Данные для регистрации',
      fields: [
        { key: 'full_name', label: 'Имя и фамилия' },
        { key: 'email', label: 'E-mail', type: 'email', required: false },
        { key: 'country', label: 'Страна', type: 'select' },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.form.fields[0]).toEqual({ key: 'full_name', label: 'Имя и фамилия', type: 'text', required: true });
    expect(r.form.fields[1].required).toBe(false);
    // A select without options becomes a text field.
    expect(r.form.fields[2].type).toBe('text');
  });

  it('makes password and code fields secret and required, and refuses card fields', () => {
    const r = checkForm({
      step: 1,
      title: 't',
      fields: [
        { key: 'email', label: 'E-mail', type: 'email' },
        { key: 'password', label: 'Heslo', type: 'text', required: false },
        { key: 'sms_code', label: 'Код из SMS', type: 'code' },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.form.fields.map(f => [f.type, f.required])).toEqual([
      ['email', true],
      ['password', true],
      ['code', true],
    ]);
    expect(checkForm({ step: 1, title: 't', fields: [{ key: 'card_number', label: 'Номер карты' }] }).ok).toBe(false);
    expect(checkForm({ step: 1, title: 't', fields: [{ key: 'cvv', label: 'CVV' }] }).ok).toBe(false);
    expect(isSecretField('card_number', 'Номер карты')).toBe(true);
    expect(isSecretField('passport_number', 'Номер паспорта')).toBe(false);
    expect(isSecretField('nationality', 'Uzbekistan')).toBe(false);
  });

  it('refuses a bad key or a repeated one', () => {
    expect(checkForm({ step: 1, title: 't', fields: [{ key: 'Full Name', label: 'x' }] }).ok).toBe(false);
    expect(
      checkForm({
        step: 1,
        title: 't',
        fields: [
          { key: 'email', label: 'a' },
          { key: 'email', label: 'b' },
        ],
      }).ok,
    ).toBe(false);
  });
});

describe('plan display', () => {
  it('a later write of the same plan replaces it in place', () => {
    const base = { conversationId: 'c', parentId: null, at: '2026-11-28T10:00:00Z' };
    const plan = (status: 'active' | 'done') => ({
      planId: 'plan-r1',
      goal: 'g',
      steps: [{ title: 'a', status }],
    });
    const branch: Entry[] = [
      { ...base, id: '1', type: 'ui', kind: 'plan', data: plan('active') },
      { ...base, id: '2', type: 'ui', kind: 'notice', data: { text: 'n' } },
      { ...base, id: '3', type: 'ui', kind: 'plan', data: plan('done') },
    ];
    const shown = toDisplay(branch);
    expect(shown.map(e => e.kind)).toEqual(['plan', 'notice']);
    expect(shown[0].kind === 'plan' && shown[0].steps[0].status).toBe('done');
  });
});

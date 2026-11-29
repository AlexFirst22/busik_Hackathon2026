// Text the user did not give (a project's description on Devpost): the agent asks for each field of the site's form,
// with a draft the user corrects, in the site's language; a long draft keeps its paragraphs.
import { describe, expect, it } from 'vitest';
import { agentSystemPrompt } from '../prompt';
import { checkForm } from '../migrant';

describe('text to write', () => {
  it('is asked field by field, with a draft, in the site’s language', () => {
    const prompt = agentSystemPrompt();
    expect(prompt).toContain('Text to write that the user did not give');
    expect(prompt).toContain('one textarea per field of the site');
    expect(prompt).toContain("in the site's language unless the user says otherwise");
  });

  it('keeps a long draft whole, with its paragraphs', () => {
    const story = `## Inspiration\n\nMigrants   lose days on Slovak offices.\n\n\n\n## What it does\n\n${'Byrokrat fills forms. '.repeat(100)}`;
    const check = checkForm({
      step: 2,
      title: 'Devpost: Busik',
      fields: [
        { key: 'elevator_pitch', label: 'Elevator pitch', value: 'An agent for   Slovak bureaucracy' },
        { key: 'about_the_project', label: 'About the project', type: 'textarea', value: story },
      ],
    });
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    const [pitch, about] = check.form.fields;
    expect(pitch.known).toBe('An agent for Slovak bureaucracy');
    expect(about.known).toContain('## Inspiration\n\nMigrants lose days on Slovak offices.\n\n## What it does');
    expect(about.known!.length).toBeGreaterThan(2000);
  });
});

import { describe, expect, it } from 'vitest';
import { aboutUserSection, agentSystemPrompt } from '../prompt';

describe('the welcome answers in the prompt', () => {
  it('says nothing when nothing was answered', () => {
    expect(aboutUserSection({})).toBeNull();
    expect(agentSystemPrompt({})).not.toContain('## About the user');
  });

  it('gives the countries and the user’s own words', () => {
    const section = aboutUserSection({
      nativeCountry: 'Ukraine',
      currentCountry: 'Slovakia',
      about: 'I am a welder.\n\nI speak Russian.',
    })!;
    expect(section).toContain('- Native country: Ukraine');
    expect(section).toContain('- Country they are in now: Slovakia');
    expect(section).toContain('<about-user>\nI am a welder. I speak Russian.\n</about-user>');
  });
});

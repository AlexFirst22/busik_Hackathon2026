import { describe, expect, it } from 'vitest';
import { aboutUserSection, agentSystemPrompt, whereToLookSection } from '../prompt';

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

describe('the countries in the prompt', () => {
  it('names the codes and tells the agent which domains to look on', () => {
    const section = aboutUserSection({ nativeCountry: 'Ukraine', currentCountry: 'Slovakia' })!;
    expect(section).toContain('- Native country: Ukraine (UA, sites on .ua)');
    expect(section).toContain('- Country they are in now: Slovakia (SK)');
  });
});

describe('where the agent looks', () => {
  it('goes from the sites that worked, to the official portals, to the country domain', () => {
    const section = whereToLookSection('SK', 'UA', true)!;
    expect(section).toContain('## Where to look, in this order');
    expect(section).toContain('1. The sites that worked before in SK');
    expect(section).toContain(
      "2. Slovakia's official portals: https://portal.minv.sk/wps/portal/domov/ecu/ecu_elektronicke_sluzby/ECU-VYSYS. Its government's sites are on gov.sk, minv.sk",
    );
    expect(section).toContain('3. Only when those do not have it: other sites on .sk');
    expect(section).toContain(
      'For documents from home (Ukraine): https://diia.gov.ua, https://www.kmu.gov.ua; official domains gov.ua.',
    );
  });

  it('starts at the official portals when nothing worked before, and copes with a country not on the list', () => {
    expect(whereToLookSection('DE', undefined, false)).toContain(
      "1. Germany's official portals: https://verwaltung.bund.de",
    );
    const us = whereToLookSection('US', undefined, false)!;
    expect(us).toContain('no list of its portals is kept');
    expect(us).toContain('other sites on .us');
    expect(whereToLookSection(undefined, 'UA', false)).toBeNull();
  });

  it('names the foreign police’s booking system for a user in Slovakia only', () => {
    const url = 'https://portal.minv.sk/wps/portal/domov/ecu/ecu_elektronicke_sluzby/ECU-VYSYS';
    expect(whereToLookSection('SK', 'UA', false)).toContain(url);
    expect(whereToLookSection('DE', 'SK', false)).not.toContain('Known services');
  });

  it('is in the agent’s prompt after the countries', () => {
    const prompt = agentSystemPrompt({ aboutUser: { nativeCountry: 'Ukraine', currentCountry: 'Slovakia' } });
    expect(prompt.indexOf('## About the user')).toBeLessThan(prompt.indexOf('## Where to look, in this order'));
  });
});

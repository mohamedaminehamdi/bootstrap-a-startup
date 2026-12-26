// BlobCrowd and StoryBars render the right states, names and controls (server render; the animations are CSS).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BlobCrowd, type CrowdPerson } from './BlobCrowd';
import { StoryBars } from './ui/StoryBars';

const people: CrowdPerson[] = [
  { id: 'P1', label: 'Salon owner', state: 'joined', age: '35-44', personality: 'cautious planner' },
  { id: 'P2', label: 'Barber', state: 'passed' },
  { id: 'P3', label: 'Student', state: 'empty' },
];

describe('BlobCrowd', () => {
  it('draws one blob per person with its state, and names each person with age and personality', () => {
    const html = renderToStaticMarkup(<BlobCrowd people={people} onOpen={() => {}} say={{ id: 'P1', text: 'I would join.', tag: 'would join' }} />);
    expect(html.match(/class="blob"/g)).toHaveLength(3);
    expect(html).toContain('data-state="joined"');
    expect(html).toContain('aria-label="Salon owner, 35-44, cautious planner: would join"');
    expect(html.match(/tabindex="0"/g)).toHaveLength(1); // one tab stop, arrows move inside
    expect(html).toContain('I would join.');
  });
  it('is decoration without onOpen: no buttons, hidden from screen readers', () => {
    const html = renderToStaticMarkup(<BlobCrowd people={people} />);
    expect(html).not.toContain('<button');
    expect(html).toContain('aria-hidden="true"');
  });
});

describe('StoryBars', () => {
  it('marks done, now and next, and says the step in words', () => {
    const html = renderToStaticMarkup(<StoryBars steps={['Key', 'Idea', 'Research']} current={1} progress={0.5} />);
    expect(html.match(/data-s="done"/g)).toHaveLength(1);
    expect(html).toContain('data-s="now" style="--p:0.5"');
    expect(html).toContain('Step 2 of 3');
    expect(html).toContain('Idea</p>');
  });
});

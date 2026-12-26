// The simulated crowd (spec §7 "rules for the crowd"): archetypes from real complaints become RUN_LIMITS.personas people,
// with traits drawn by code. People are labels, never names. Non-target people are 40% of the crowd.
import { AGES, type Archetype, type Brief, type Persona } from '../contracts/run';
import type { PersonaCard } from '../contracts/skills';
import { pick, rng, shuffle } from './random';

export const NON_TARGET_SHARE = 0.4;
export const ARCHETYPES_ASKED = 20;
/** First batch of each variant is small so the first posts appear within seconds (S9); the rest are 25 per call. */
export const BATCH_SIZES = { first: 5, rest: 25 } as const;

const CHANNELS = ['a friend sent the link', 'a community forum', 'a group chat', 'a newsletter', 'a social feed', 'a search result', 'an ad'];
const MOOD = { low: 'open', mid: 'unsure', high: 'sceptical' } as const;
/** Spread by person number, so a crowd always mixes them (7 is coprime with the other trait cycles). Same list in skills/test-idea. */
export const PERSONALITIES = [
  'cautious planner who researches before trying anything new',
  'early adopter who enjoys new tools and signs up on a whim',
  'busy pragmatist with little time who wants things that just work',
  'analytical type who wants specifics and numbers before deciding',
  'social type who goes with what friends and peers recommend',
  'perfectionist who notices sloppy details and judges quality hard',
  'easygoing and open-minded, but quick to lose interest',
] as const;

/** Scale weights so target people are 60% and non-target people 40%, then hand out seats by largest remainder. */
export function seatCounts(archetypes: Pick<Archetype, 'target' | 'weight'>[], total: number): number[] {
  const share = (target: boolean) => archetypes.filter((a) => a.target === target).reduce((s, a) => s + Math.max(a.weight, 0.001), 0);
  const t = share(true), n = share(false);
  const exact = archetypes.map((a) => (total * Math.max(a.weight, 0.001) * (a.target ? 1 - NON_TARGET_SHARE : NON_TARGET_SHARE)) / (a.target ? t : n));
  const seats = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; seats.reduce((s, x) => s + x, 0) < total; k++) seats[order[k % order.length][1]]++;
  return seats;
}

/** Expands archetypes into people. Target people cycle through their archetype's complaints (each is a person's seed). */
export function expandCrowd(archetypes: Archetype[], total: number, seed: string): Persona[] {
  const rand = rng(`${seed}:crowd`);
  const seats = seatCounts(archetypes, total);
  const people: Persona[] = [];
  archetypes.forEach((a, i) => {
    const ages = a.ages?.length ? a.ages : AGES;
    for (let k = 0; k < seats[i]; k++) {
      const scepticism = pick(['low', 'mid', 'mid', 'high', 'high'] as const, rand);
      people.push({
        id: `P${people.length + 1}`,
        archetypeId: a.id,
        label: a.target ? `${a.label.slice(0, 60)} · ${MOOD[scepticism]}` : `Not the target · ${a.label.slice(0, 50)}`,
        target: a.target,
        complaintId: a.target ? a.complaintIds[k % a.complaintIds.length] : null,
        avatarSeed: Math.floor(rand() * 2 ** 31),
        traits: {
          budget: pick(['tight', 'some', 'some', 'comfortable'] as const, rand),
          scepticism,
          channel: pick(CHANNELS, rand),
          age: ages[k % ages.length],
          personality: PERSONALITIES[(people.length + 1) % PERSONALITIES.length],
        },
        workaround: a.workaround,
        worry: a.worry,
      });
    }
  });
  return people;
}

/** What a simulated person knows about themself: never the founder's goal, hopes or name. */
export function personaCard(p: Persona, brief: Brief | null): PersonaCard {
  const complaint = p.complaintId ? (brief?.complaints.find((c) => c.id === p.complaintId)?.quote ?? null) : null;
  return {
    id: p.id,
    label: p.label,
    target: p.target,
    complaint,
    workaround: p.workaround,
    worry: p.worry,
    budget: p.traits.budget,
    scepticism: p.traits.scepticism,
    channel: p.traits.channel,
    age: p.traits.age,
    personality: p.traits.personality,
  };
}

/** Shuffled batches; membership changes every round and repeat (amendment fix 8). */
export function batches<T>(people: readonly T[], salt: string, sizes: { first: number; rest: number } = BATCH_SIZES): T[][] {
  const order = shuffle(people, rng(salt));
  const out: T[][] = [];
  for (let i = 0; i < order.length; ) {
    const n = out.length === 0 ? sizes.first : sizes.rest;
    out.push(order.slice(i, i + n));
    i += n;
  }
  return out;
}

/** "Wed 13 Jan 2027": the end date a simulated person sees on the page (14 days after the run started). */
export function endsOn(fromIso: string, days = 14): string {
  const d = new Date(Date.parse(fromIso) + days * 864e5);
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d).replace(',', '');
}

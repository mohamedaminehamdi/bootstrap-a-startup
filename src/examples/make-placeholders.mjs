// PLACEHOLDER example runs, so the studio UI can be built and judged before real recorded runs exist. Owner: UI builder.
// Run: node src/examples/make-placeholders.mjs   (writes src/examples/placeholder-*.json, deterministic)
// Every file is marked three ways so it cannot reach production unnoticed:
//   - run.id starts with "placeholder-"; the UI shows a "Placeholder data" banner wherever such a run is rendered
//   - models say "placeholder (no model ran)" and every source URL is on example.org (reserved for examples)
//   - `RELEASE=1 npm test` fails while any placeholder-*.json is left in src/examples (src/components/examples.test.ts)
// The engine builder replaces these with real recorded runs (same Run format), then deletes this script and the JSON files.
// ponytail: the numbers below copy the shape of stats.mjs with simple formulas; real runs get them from stats.mjs.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprint } from '../../skills/shared/fingerprint.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = { id: 'waitlist', version: 1 };
const MODEL = 'placeholder (no model ran)';
const PEOPLE = 200;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];
const round3 = (x) => Math.round(x * 1000) / 1000;
function wilson(k, n) {
  if (!n) return { low: 0, mid: 0, high: 0 };
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { low: round3(Math.max(0, c - h)), mid: round3(p), high: round3(Math.min(1, c + h)) };
}
/** Two-sided exact binomial test at 0.5 (McNemar / sign test). */
function exactP(b, c) {
  const n = b + c;
  if (!n) return 1;
  const k = Math.min(b, c);
  let tail = 0, coef = 1;
  for (let i = 0; i <= k; i++) {
    if (i > 0) coef = (coef * (n - i + 1)) / i;
    tail += coef / 2 ** n;
  }
  return round3(Math.min(1, 2 * tail));
}
function chanceBBeatsA(jA, nA, jB, nB) {
  const m = (j, n) => (j + 1) / (n + 2), v = (j, n) => ((j + 1) * (n - j + 1)) / ((n + 2) ** 2 * (n + 3));
  const z = (m(jB, nB) - m(jA, nA)) / Math.sqrt(v(jA, nA) + v(jB, nB));
  // normal CDF (Abramowitz-Stegun)
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return round3(z > 0 ? 1 - p : p);
}

const IDEAS = [
  {
    slug: 'no-key-pass',
    seed: 7,
    createdAt: '2026-12-21T09:00:00Z',
    idea: {
      text: 'A paid version of Test Screening that needs no API key: pay about two dollars per test and we run the simulated crowd for you.',
      audience: 'Founders and indie makers testing an idea',
      price: 'About $2 per test',
    },
    copy: {
      A: {
        productName: 'Test Screening Pass',
        headline: 'Rehearse your launch page without setting up an API key',
        subhead: 'Pay about two dollars per test. We run the simulated crowd, then you publish the same page to real people.',
        benefits: ['No developer account or key to manage', 'The same research, crowd and live page as the open version', 'Pay per test, nothing monthly'],
        audience: 'Founders and indie makers testing an idea',
        price: 'About $2 per test',
      },
      B: {
        productName: 'Test Screening Pass',
        headline: 'Find out which pitch to share before you spend a week on it',
        subhead: 'Two page versions, 200 simulated first impressions and a real waitlist test, for about two dollars.',
        benefits: ['See the objections before strangers do', 'Fix the pitch and re-run in minutes', 'Pay per test, nothing monthly'],
        audience: 'Founders and indie makers testing an idea',
        price: 'About $2 per test',
      },
    },
    edits: [
      { variant: 'A', field: 'subhead', to: 'Pay about two dollars per test, no subscription. We run the simulated crowd, then you publish the same page to real people.', why: 'Price worries came up most; say there is no subscription.' },
      { variant: 'B', field: 'benefits.0', to: 'See the objections before you share it anywhere', why: 'Several people asked who sees the page first.' },
    ],
    angles: { A: 'Pain-led: the API key is the hurdle.', B: 'Outcome-led: pick the better pitch before sharing it.' },
    complaints: [
      ['Every tool wants me to make a developer account and paste a key before I can even try it.', 'anxiety'],
      ['I spent two weeks building a landing page nobody visited.', 'push'],
      ['Asking friends for feedback just gets me polite thumbs up.', 'push'],
      ['I do not trust AI feedback that only ever says nice things.', 'anxiety'],
      ['I would pay a few dollars to know which headline to use before posting.', 'pull'],
      ['I already use a spreadsheet and a free page builder, it works fine.', 'habit'],
      ['Ad tests cost me fifty dollars before I learned anything.', 'push'],
      ['I just want to see if strangers care, without a big setup.', 'pull'],
    ],
    archetypes: [
      ['Solo maker, first idea', true, [0, 1, 7], 'Asks friends and posts in one community', 'Wasting money on a gimmick', 0.24, [0.13, 0.17]],
      ['Second-time founder', true, [2, 3], 'Runs small ad tests by hand', 'Simulated people being too kind', 0.18, [0.08, 0.12]],
      ['Indie developer with side projects', true, [4, 6], 'Ships fast and watches analytics', 'Paying for something they could script', 0.18, [0.1, 0.09]],
      ['Agency marketer', true, [5], 'Uses a page builder and paid traffic', 'Another tool to learn', 0.1, [0.05, 0.07]],
      ['Student browsing for side ideas', false, [], 'No current process', 'No idea to test yet', 0.16, [0.02, 0.02]],
      ['Developer who already has a key', false, [], 'Uses the free open version', 'Paying for what is free', 0.14, [0.02, 0.03]],
    ],
    questions: ['Does my key or my idea get stored anywhere?', 'Who sees the published page first?', 'How is this different from asking an AI chat directly?', 'Can I run it twice on the same idea?', 'What happens if nobody visits the real page?'],
    objectionLines: {
      price: 'Two dollars is fine once, but I test many ideas.',
      trust: 'I am not sure simulated people tell me anything real.',
      'have-a-tool': 'I already have a key and the open version works.',
      'not-for-me': 'I do not have an idea to test right now.',
      unclear: 'I could not tell what I get for the two dollars.',
      privacy: 'I would not paste an unannounced idea into a web page.',
    },
    published: { slug: 'no-key-pass', status: 'live', showcase: true, publishedAt: '2026-12-21T12:00:00Z', expiresAt: '2027-01-04T12:00:00Z' },
    real: { A: [96, 3], B: [92, 5], bySource: [['friends', 104, 6], ['community', 61, 2], ['direct', 23, 0]] },
  },
];

const LINES = {
  5: ['This is my exact problem. I would put my email in now.', 'Yes, I want to hear when this exists.', 'I would join today. This is a weekly headache for me.', 'Signing up. I have wanted this for a while.'],
  4: ['Looks useful. I would save it and read more first.', 'Interesting. I want to see how it works before joining.', 'Close to what I need. I would come back to it.', 'I like the idea. Not joining yet, but saving it.'],
  2: ['Maybe later. It is not urgent for me right now.', 'Not now. I might look again another time.', 'Fine idea, just not a priority this month.'],
  1: ['Not for me.', 'I would scroll past this.', 'This does not solve anything I have.'],
};
const INTENT = {
  5: 'I would join the waitlist now because it fixes a problem I have every week.',
  4: 'I would save the page and read more before deciding.',
  3: 'I would ask a question first: ',
  2: 'I would leave it for now and maybe glance at it later.',
  1: 'I would close the page and not come back.',
};

async function build(cfg) {
  const r = rng(cfg.seed);
  const at0 = Date.parse(cfg.createdAt);
  const iso = (ms) => new Date(at0 + ms).toISOString().replace('.000Z', 'Z');
  const sources = cfg.complaints.map((_, i) => ({
    id: `S${i + 1}`,
    url: `https://example.org/placeholder/${cfg.slug}/post-${i + 1}`,
    title: `Placeholder source ${i + 1} (not a real post)`,
    quote: '',
  }));
  const extraSources = ['Placeholder market overview', 'Placeholder price list', 'Placeholder past attempt write-up'].map((title, i) => ({
    id: `S${sources.length + i + 1}`,
    url: `https://example.org/placeholder/${cfg.slug}/ref-${i + 1}`,
    title: `${title} (not a real page)`,
    quote: '',
  }));
  const allSources = [...sources, ...extraSources];
  const [sMarket, sPrice, sPast] = extraSources.map((s) => s.id);
  const complaints = cfg.complaints.map(([quote, force], i) => ({ id: `C${i + 1}`, quote, force, sourceId: `S${i + 1}`, excluded: false }));
  const claim = (text, ids = []) => ({ text, sourceIds: ids });
  const brief = {
    summary: `PLACEHOLDER brief for "${cfg.copy.A.productName}". Real runs fill this from cited research. ${cfg.idea.text}`,
    canvas: {
      problem: claim(cfg.complaints[0][0], ['S1']),
      customers: claim(cfg.idea.audience, ['S2']),
      promise: claim(cfg.copy.A.headline),
      solution: claim(cfg.idea.text),
      channels: claim('Communities the audience already reads, and direct messages to people met there.', [sMarket]),
      revenue: claim(cfg.idea.price, [sPrice]),
      costs: claim('Hosting, messaging and the founder’s time.'),
      metrics: claim('Waitlist sign-ups per 100 visitors, then paying users after a pilot.'),
      advantage: claim('None yet. A placeholder brief cannot know.'),
    },
    competitors: [
      { name: 'Placeholder competitor one', price: 'From $12 a month', url: '', gap: 'Built for bigger teams; more than this audience needs.', sourceIds: [sMarket] },
      { name: 'Placeholder competitor two', price: 'Free', url: '', gap: 'Covers part of the job; people still do the rest by hand.', sourceIds: [] },
    ],
    pastAttempts: [
      { name: 'Placeholder past attempt', whatHappened: 'Launched a similar tool and closed within two years.', whyItFailed: 'Too few people paid after the free trial.', from: 'snapshot', sourceIds: [sPast] },
    ],
    complaints,
    priceAnchors: [{ what: 'What people pay today for a nearby tool', price: 'About $10 a month', sourceIds: [sPrice] }],
    risks: [
      { kind: 'cb-insights', title: 'No market need', detail: 'The most common root cause in the CB Insights 2021 edition. Check that people pay for the problem today.', sourceIds: [] },
      { kind: 'founder-fit', title: 'Does the founder have this problem?', detail: 'Placeholder: a real brief asks this of the founder directly.', sourceIds: [] },
    ],
    questions: ['When did this last happen to you? What did you do?', 'What have you tried already, and what did it cost?', 'Who else is involved when it goes wrong?'],
  };

  const variants1 = {};
  for (const v of ['A', 'B']) variants1[v] = { copy: cfg.copy[v], fingerprint: await fingerprint(TEMPLATE, cfg.copy[v]) };
  const copy2 = structuredClone(cfg.copy);
  for (const e of cfg.edits) {
    const [f, i] = e.field.split('.');
    if (i === undefined) copy2[e.variant][f] = e.to;
    else copy2[e.variant][f][Number(i)] = e.to;
  }
  const variants2 = {};
  for (const v of ['A', 'B']) variants2[v] = { copy: copy2[v], fingerprint: await fingerprint(TEMPLATE, copy2[v]) };

  const archetypes = cfg.archetypes.map(([label, target, cids, workaround, worry, weight], i) => ({
    id: `A${i + 1}`,
    label,
    target,
    complaintIds: cids.map((c) => `C${c + 1}`),
    workaround,
    worry,
    weight,
  }));
  const moods = ['curious', 'sceptical', 'busy', 'hopeful', 'tired of tools', 'practical'];
  const channels = ['a community forum', 'a group chat', 'a newsletter', 'a friend’s post', 'a search result'];
  const personas = [];
  const homes = [];
  cfg.archetypes.forEach(([, , , , , weight], ai) => {
    const n = ai === cfg.archetypes.length - 1 ? PEOPLE - personas.length : Math.round(weight * PEOPLE);
    for (let k = 0; k < n; k++) {
      const a = archetypes[ai];
      const id = `P${personas.length + 1}`;
      personas.push({
        id,
        archetypeId: a.id,
        label: `${a.label}, ${pick(r, moods)}`,
        target: a.target,
        complaintId: a.target ? a.complaintIds[k % a.complaintIds.length] : null,
        avatarSeed: Math.floor(r() * 100000),
        traits: { budget: pick(r, ['tight', 'some', 'comfortable']), scepticism: pick(r, ['low', 'mid', 'high']), channel: pick(r, channels) },
        workaround: a.workaround,
        worry: a.worry,
      });
      homes.push(ai);
    }
  });
  // Shuffle seat order so archetypes are spread through the house.
  for (let i = personas.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [personas[i], personas[j]] = [personas[j], personas[i]];
    [homes[i], homes[j]] = [homes[j], homes[i]];
  }

  const tags = Object.keys(cfg.objectionLines);
  function anchorFor(pi, v, boost, noise) {
    const [, target, , , , , rates] = cfg.archetypes[homes[pi]];
    const p5 = Math.min(0.9, rates[v === 'A' ? 0 : 1] * boost);
    const x = r() + noise;
    if (x < p5) return 5;
    if (x < p5 + (target ? 0.22 : 0.08)) return 4;
    if (x < p5 + (target ? 0.38 : 0.14)) return 3;
    return x < 0.75 ? 2 : 1;
  }

  function makeRound(n, variants, boosts, prev) {
    const reactions = [];
    const skipped = { A: 0, B: 0 };
    const order = personas.map((_, i) => i);
    let b = 0;
    for (const v of ['A', 'B']) {
      for (let s = 0; s < order.length; s += 15, b++) {
        for (let k = s; k < Math.min(s + 15, order.length); k++) {
          const pi = order[k];
          const p = personas[pi];
          if (r() < 0.006) {
            skipped[v]++;
            continue;
          }
          const before = prev?.get(`${p.id}${v}`);
          // Round 2: the same people, a fixed pitch. Most keep their answer; some move one step.
          const x = r();
          const anchor = before ? Math.max(1, Math.min(5, before + (x < boosts[v] - 1 ? 1 : x > 0.93 ? -1 : 0))) : anchorFor(pi, v, 1, 0);
          const objection = anchor >= 5 ? null : p.target ? pick(r, tags.filter((t) => t !== 'not-for-me')) : 'not-for-me';
          const question = pick(r, cfg.questions);
          const impression =
            anchor === 3 ? question : anchor <= 2 && objection && r() < 0.6 ? cfg.objectionLines[objection] ?? pick(r, LINES[anchor]) : pick(r, LINES[anchor]);
          const price =
            p.target && r() < 0.7
              ? (() => {
                  const base = 4 + r() * 10;
                  return { tooCheap: Math.round(base * 0.4), bargain: Math.round(base), expensive: Math.round(base * 1.8), tooExpensive: Math.round(base * 2.6) };
                })()
              : null;
          const at = 1800 + Math.floor(b / 3) * 7000 + (b % 3) * 2300 + (k - s) * 60 + Math.floor(r() * 400);
          reactions.push({
            id: `R${n}-${v}-${p.id}`,
            personaId: p.id,
            variant: v,
            at,
            impression,
            intent: anchor === 3 ? INTENT[3] + question : INTENT[anchor],
            objection,
            price,
            anchor,
          });
        }
      }
    }
    reactions.sort((x, y) => x.at - y.at);
    const top = reactions.filter((x) => x.anchor === 3).slice(0, 6);
    const replyLines = ['Same question here.', 'I wondered the same thing.', 'The page does not say, which worries me too.', 'I assumed it works with what you have already.'];
    const replies = top.flatMap((t, i) =>
      [0, 1].map((j) => ({
        id: `Y${n}-${i}-${j}`,
        parentId: t.id,
        personaId: personas[(i * 7 + j * 13 + 3) % personas.length].id,
        at: t.at + 4000 + j * 2500,
        text: pick(r, replyLines),
      })),
    );
    const tally = { A: null, B: null };
    const anchors = new Map(reactions.map((x) => [`${x.personaId}${x.variant}`, x.anchor]));
    for (const v of ['A', 'B']) {
      const mine = reactions.filter((x) => x.variant === v);
      const joined = mine.filter((x) => x.anchor === 5).length;
      tally[v] = { shown: mine.length + skipped[v], judged: mine.length, joined, interested: mine.filter((x) => x.anchor === 4).length, joinRate: wilson(joined, mine.length) };
    }
    let onlyA = 0, onlyB = 0;
    for (const p of personas) {
      const a = anchors.get(`${p.id}A`), bb = anchors.get(`${p.id}B`);
      if (a === undefined || bb === undefined) continue;
      if (a === 5 && bb !== 5) onlyA++;
      if (bb === 5 && a !== 5) onlyB++;
    }
    const p = exactP(onlyA, onlyB);
    const counts = new Map();
    for (const x of reactions) if (x.objection) counts.set(x.objection, (counts.get(x.objection) ?? 0) + 1);
    const objections = [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b2) => b2.count - a.count);
    const priced = reactions.filter((x) => x.price);
    const med = (k) => {
      const s = priced.map((x) => x.price[k]).sort((a, b2) => a - b2);
      return s[Math.floor(s.length / 2)];
    };
    const roundTally = {
      A: tally.A,
      B: tally.B,
      paired: { onlyA, onlyB, p, verdict: p < 0.05 ? (onlyB > onlyA ? 'B' : 'A') : 'no-clear-winner' },
      objections,
      price: priced.length >= 10 ? { low: med('bargain'), high: med('expensive'), answers: priced.length } : null,
    };
    let change = null;
    if (prev) {
      change = {};
      for (const v of ['A', 'B']) {
        let toward = 0, away = 0;
        for (const x of reactions.filter((y) => y.variant === v)) {
          const before = prev.get(`${x.personaId}${v}`);
          if (before === undefined) continue;
          if (x.anchor > before) toward++;
          if (x.anchor < before) away++;
        }
        const cp = exactP(toward, away);
        change[v] = { toward, away, p: cp, verdict: cp < 0.05 ? (toward > away ? 'better' : 'worse') : 'no-clear-change' };
      }
    }
    const summaries = {
      price: 'People liked the idea but balked at paying monthly for something they need now and then.',
      trust: 'People were not sure the product would work as described, or who stands behind it.',
      'have-a-tool': 'People already patch this with a tool or habit they have and do not see why they should switch.',
      'not-for-me': 'People outside the target audience scrolled past, as expected.',
      unclear: 'People could not tell how it works from the page alone.',
      privacy: 'People worried about what data is kept and who sees it.',
      timing: 'People said the timing is wrong, not the idea.',
    };
    const groups = objections.slice(0, 5).map(({ tag, count }) => ({
      tag,
      count,
      summary: `PLACEHOLDER. ${summaries[tag] ?? 'Other worries.'}`,
      reactionIds: reactions.filter((x) => x.objection === tag).slice(0, 3).map((x) => x.id),
    }));
    const edits =
      n === 1
        ? cfg.edits.map((e) => {
            const [f, i] = e.field.split('.');
            const from = i === undefined ? cfg.copy[e.variant][f] : cfg.copy[e.variant][f][Number(i)];
            return { variant: e.variant, field: e.field, from, to: e.to, why: e.why };
          })
        : [];
    const startMs = n === 1 ? 20 * 60_000 : 45 * 60_000;
    const last = Math.max(...reactions.map((x) => x.at), ...replies.map((x) => x.at));
    return {
      round: {
        n,
        startedAt: iso(startMs),
        finishedAt: iso(startMs + last + 3000),
        model: MODEL,
        variants,
        reactions,
        replies,
        skipped,
        tally: roundTally,
        change,
        objections: { groups, edits },
      },
      anchors,
    };
  }

  const r1 = makeRound(1, variants1, { A: 1, B: 1 }, null);
  const r2 = makeRound(2, variants2, { A: 1.2, B: 1.1 }, r1.anchors);

  const repeats = [0, 1, 2].map(() => {
    const out = {};
    for (const v of ['A', 'B']) {
      const t = r2.round.tally[v];
      out[v] = { shown: t.judged, joined: Math.max(0, t.joined + Math.round((r() - 0.5) * 8)) };
    }
    return out;
  });
  const rates = {};
  for (const v of ['A', 'B']) {
    const rs = repeats.map((x) => x[v].joined / x[v].shown);
    const j = repeats.reduce((s, x) => s + x[v].joined, 0), n = repeats.reduce((s, x) => s + x[v].shown, 0);
    rates[v] = { low: round3(Math.min(...rs)), mid: round3(j / n), high: round3(Math.max(...rs)) };
  }
  const jA = repeats.reduce((s, x) => s + x.A.joined, 0), jB = repeats.reduce((s, x) => s + x.B.joined, 0);
  const nA = repeats.reduce((s, x) => s + x.A.shown, 0), nB = repeats.reduce((s, x) => s + x.B.shown, 0);
  const chance = chanceBBeatsA(jA, nA, jB, nB);
  const forecast = {
    model: MODEL,
    personaCount: PEOPLE,
    fingerprints: { A: variants2.A.fingerprint, B: variants2.B.fingerprint },
    repeats,
    rates,
    chanceBBeatsA: chance,
    winner: chance >= 0.95 ? 'B' : chance <= 0.05 ? 'A' : 'none',
    target: 0.05,
    frozen: { id: `00000000-0000-4000-8000-${String(cfg.seed).padStart(12, '0')}`, frozenAt: iso(70 * 60_000) },
  };

  let report = null;
  if (cfg.real) {
    const [vA, sA] = cfg.real.A, [vB, sB] = cfg.real.B;
    const pooledSim = { low: Math.min(rates.A.low, rates.B.low), mid: round3((rates.A.mid + rates.B.mid) / 2), high: Math.max(rates.A.high, rates.B.high) };
    const real = wilson(sA + sB, vA + vB);
    const stage = Math.min(vA, vB) < 50 ? 'counts-only' : vA + vB < 200 ? 'early' : 'comparable';
    const hot = pooledSim.mid > real.high, cold = pooledSim.mid < real.low;
    report = {
      capturedAt: '2026-12-28T10:00:00Z',
      real: { A: { visitors: vA, signups: sA }, B: { visitors: vB, signups: sB } },
      bySource: cfg.real.bySource.map(([source, visitors, signups]) => ({ source, visitors, signups })),
      flagged: 2,
      stage,
      level: { simulated: pooledSim, real: stage === 'counts-only' ? null : real, verdict: stage === 'counts-only' ? 'not-yet' : hot ? 'ran-hot' : cold ? 'ran-cold' : real.high - real.low > 0.08 ? 'within-range-wide' : 'within-range' },
      winner: { chanceBBeatsA: chanceBBeatsA(sA, vA, sB, vB), callAt: 0.95, visitorsStillNeeded: 220, realWinner: null, simPicked: forecast.winner, verdict: 'not-called-yet' },
      target: { rate: 0.05, hit: (sA + sB) / (vA + vB) >= 0.05 },
      nextTests: 'PLACEHOLDER. A real run writes this with the compare-and-next-tests skill: for example, a concierge test with five people you already know who have the problem. The waitlist keeps no emails, so it cannot be contacted.',
    };
  }

  const tokens = { inputTokens: 412000, outputTokens: 96000, webSearches: 12, costUsd: 1.1 };
  return {
    schemaVersion: 1,
    id: `placeholder-${cfg.slug}`,
    createdAt: cfg.createdAt,
    updatedAt: iso(80 * 60_000),
    idea: cfg.idea,
    provider: 'mock',
    models: { writer: MODEL, crowd: MODEL },
    example: true,
    sources: allSources,
    research: {
      market: { text: `PLACEHOLDER research. A real run streams cited prose here about the market and competitors for: ${cfg.idea.text} [${sMarket}]`, sourceIds: [sMarket] },
      past: { text: 'PLACEHOLDER research on past attempts and why they failed. [' + sPast + ']', sourceIds: [sPast] },
      customers: { text: 'PLACEHOLDER research on customers, their complaints and what they pay today. [S1] [S2] [' + sPrice + ']', sourceIds: ['S1', 'S2', sPrice] },
    },
    brief,
    variants: variants2,
    launch: {
      angles: cfg.angles,
      post: {
        title: `Testing an idea: ${cfg.copy.A.productName}`,
        body: `PLACEHOLDER launch post. I am testing an idea before building it: ${cfg.idea.text} If it sounds useful, the waitlist page is linked below. Nothing is for sale yet.`,
      },
      ads: [
        { variant: 'A', headline: cfg.copy.A.productName, body: cfg.copy.A.headline },
        { variant: 'B', headline: cfg.copy.B.productName, body: cfg.copy.B.headline },
        { variant: 'B', headline: 'Not built yet', body: `${cfg.copy.B.subhead.slice(0, 100)}` },
      ],
    },
    archetypes,
    personas,
    rounds: [r1.round, r2.round],
    askWhy: r1.round.reactions
      .filter((x) => x.anchor === 3)
      .slice(0, 3)
      .map((x, i) => ({
        personaId: x.personaId,
        variant: x.variant,
        question: ['Why did you hold back?', 'What would make you join?', 'What did the page not tell you?'][i],
        answer: `PLACEHOLDER answer, in character. ${x.impression} If the page answered that, I would think about joining.`,
        at: iso(40 * 60_000 + i * 30_000),
      })),
    forecast,
    published: cfg.published,
    report,
    usage: tokens,
  };
}

for (const cfg of IDEAS) {
  const run = await build(cfg);
  writeFileSync(path.join(here, `placeholder-${cfg.slug}.json`), JSON.stringify(run));
  console.log(`placeholder-${cfg.slug}.json`, run.personas.length, 'people', run.rounds.map((x) => x.reactions.length).join('+'), 'reactions');
}

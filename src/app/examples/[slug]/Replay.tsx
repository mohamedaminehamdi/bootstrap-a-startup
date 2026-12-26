'use client';
// The example's crowd: the recorded reactions as blobs, replayed at real speed from their `at` times. Owner: content builder.
// The server renders the finished round (reads without JavaScript); it plays once when it scrolls into view, and with
// reduced motion it stays finished. Numbers come from code: the live counts while it plays, the round's tally after.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Persona, Reaction, Round } from '@/contracts/run';
import type { VariantId } from '@/contracts/template';
import { BlobCrowd, crowdPerson, who } from '@/components/BlobCrowd';
import { OBJECTION_LABEL, SEAT_LABEL, liveCounts, pct, rangeText, seatState } from '@/components/numbers';
import { Sheet } from '@/components/ui/Sheet';
import { Tag, sticker } from '@/components/ui/Sticker';

export type ReplayReaction = Pick<Reaction, 'personaId' | 'variant' | 'anchor' | 'at' | 'impression' | 'intent' | 'objection'>;
export type ReplayRound = { n: number; reactions: ReplayReaction[]; tally: Round['tally']; headline: Record<VariantId, string> };

const LEGEND = [
  ['joined', 'would join'],
  ['interested', 'keen'],
  ['asked', 'asked'],
  ['passed', 'passed'],
  ['other', 'other'],
] as const;
const TAIL = 400; // ms after the last reaction before the round counts as finished

/** "cautious planner who researches before trying anything new" -> "cautious planner": the bubble and blob names stay short; the
 *  person's sheet has the whole line. */
const short = (s?: string) => s?.split(/ who |, but /)[0];

/** The bubble's words: the first sentence of the impression (the whole quote is in the person's sheet). */
const firstSentence = (s: string) => {
  const m = s.match(/^.{12,}?[.!?](?=\s|$)/);
  return m ? m[0] : s;
};

export function Replay({ personas, complaints, rounds, tools }: { personas: Persona[]; complaints: Record<string, string>; rounds: ReplayRound[]; tools?: ReactNode }) {
  const [ri, setRi] = useState(0);
  const [v, setV] = useState<VariantId>('A');
  const [t, setT] = useState(Infinity); // ms into the round; Infinity = finished
  const [playing, setPlaying] = useState(false);
  const [sayId, setSayId] = useState<string | null>(null); // null: the first person who reacted
  const [open, setOpen] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const calm = useRef(true);

  const round = rounds[ri];
  const sorted = useMemo(() => [...round.reactions].sort((a, b) => a.at - b.at), [round]);
  const end = (sorted.at(-1)?.at ?? 0) + TAIL;
  const shown = useMemo(() => sorted.filter((r) => r.at <= t), [sorted, t]);
  const done = t >= end;

  // The clock: from t, at real speed, 10 frames a second.
  useEffect(() => {
    if (!playing) return;
    const from = performance.now() - (Number.isFinite(t) ? t : 0);
    const id = setInterval(() => {
      const now = performance.now() - from;
      if (now >= end) {
        setT(Infinity);
        setPlaying(false);
      } else setT(now);
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only on play/pause or a new round
  }, [playing, end]);

  // Play once when the crowd scrolls into view; reduced motion keeps the finished round.
  useEffect(() => {
    calm.current = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = box.current;
    if (calm.current || !el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        setT(0);
        setPlaying(true);
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const mine = useMemo(() => new Map(shown.filter((r) => r.variant === v).map((r) => [r.personaId, r])), [shown, v]);
  const byId = useMemo(() => new Map(personas.map((p) => [p.id, p])), [personas]);
  const people = personas.map((p) => ({ ...crowdPerson(p, mine.get(p.id) as Reaction | undefined), personality: short(p.traits.personality) }));
  const talkers = [...mine.values()].filter((r) => byId.get(r.personaId)?.target).map((r) => r.personaId);
  const speaker = mine.get(sayId ?? talkers[0] ?? '');
  const speakerState = speaker && seatState(byId.get(speaker.personaId)!, speaker as Reaction);
  const say =
    speaker && speakerState
      ? { id: speaker.personaId, text: firstSentence(speaker.impression), tag: speaker.objection && speakerState !== 'joined' ? OBJECTION_LABEL[speaker.objection] : SEAT_LABEL[speakerState] }
      : null;

  // One speech bubble at a time: a new person who has reacted, every 2.6 s.
  const talkersRef = useRef<string[]>([]);
  useEffect(() => {
    talkersRef.current = talkers;
  });
  useEffect(() => {
    if (calm.current) return;
    let n = 0;
    const id = setInterval(() => {
      const list = talkersRef.current;
      if (list.length) setSayId(list[(n++ * 7) % list.length]);
    }, 2600);
    return () => clearInterval(id);
  }, []);

  const live = liveCounts(shown as Reaction[]);
  const rate = (x: VariantId) => (done && round.tally ? round.tally[x].joinRate : live[x].judged ? live[x].rate : null);
  const person = open ? byId.get(open) : undefined;

  const play = (i = ri) => {
    setRi(i);
    setT(0);
    setPlaying(true);
  };

  return (
    <>
      <div className="ex-top">
        <h2 id="crowd-h">{rounds.length > 1 ? (ri === 0 ? 'First look' : 'After the fix') : 'The crowd'}</h2>
        {rounds.length > 1 && (
          <div className="ex-seg" role="group" aria-label="Round">
            {rounds.map((r, i) => (
              <button key={r.n} type="button" className={sticker('white', 'sm')} aria-pressed={i === ri} onClick={() => play(i)}>
                Round {r.n}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className={sticker('lemon', 'sm')}
          onClick={() => (playing ? setPlaying(false) : done ? play() : setPlaying(true))}
        >
          {playing ? 'Pause' : done ? 'Replay' : 'Play'}
        </button>
      </div>

      <div className="ex-stage" ref={box}>
        <BlobCrowd people={people} say={say} onOpen={setOpen} label={`${personas.length} simulated people, round ${round.n}, version ${v}`} />
      </div>

      <div className="ex-bar">
        {(['A', 'B'] as const).map((x) => {
          const r = rate(x);
          return (
          <button
            key={x}
            type="button"
            className="ex-num has-tip"
            aria-pressed={v === x}
            onClick={() => setV(x)}
            aria-label={r ? `Version ${x}: ${pct(r.mid)} would join, simulated, range ${rangeText(r)}` : `Version ${x}: waiting for reactions`}
          >
            <b aria-hidden="true">{x}</b>
            <strong aria-hidden="true">{r ? pct(r.mid) : '...'}</strong>
            <small aria-hidden="true">{r ? rangeText(r) : 'waiting'}</small>
            <Tag>Simulated</Tag>
            <span className="tip" aria-hidden="true">
              {round.headline[x]}
            </span>
          </button>
          );
        })}
        <ul className="ex-legend" aria-label="Key">
          {LEGEND.map(([s, word]) => (
            <li key={s}>
              <i className="blob" data-state={s} aria-hidden="true" />
              {word}
            </li>
          ))}
        </ul>
        <div className="ex-tools">{tools}</div>
      </div>

      <Sheet open={!!person} onClose={() => setOpen(null)} title={person ? who({ ...crowdPerson(person), personality: short(person.traits.personality) }) : ''}>
        {person && (
          <div className="ex-person">
            {person.traits.personality && <p className="c-small">Personality: {person.traits.personality}.</p>}
            {person.complaintId && complaints[person.complaintId] && (
              <>
                <p className="c-small">
                  <Tag>Simulated</Tag> Seeded from a real complaint:
                </p>
                <blockquote>&ldquo;{complaints[person.complaintId]}&rdquo;</blockquote>
              </>
            )}
            {(['A', 'B'] as const).map((x) => {
              const r = round.reactions.find((y) => y.personaId === person.id && y.variant === x);
              if (!r) return null;
              return (
                <div key={x}>
                  <h3>
                    Version {x} <Tag tone="lemon">{SEAT_LABEL[seatState(person, r as Reaction)]}</Tag>
                  </h3>
                  <p>{r.impression}</p>
                  <p className="c-small">{r.intent}</p>
                </div>
              );
            })}
          </div>
        )}
      </Sheet>
    </>
  );
}

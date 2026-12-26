'use client';
// The home idea box. Go starts Practice with the typed idea, or with the stylist sample when the box is empty.
// Owner: foundation builder. A full navigation, so the studio reads ?practice=1&idea= on a fresh mount.
import { useState } from 'react';
import { Tag } from './ui/Sticker';

export function HomeIdea() {
  const [text, setText] = useState('');
  return (
    <form
      className="idea-go"
      onSubmit={(e) => {
        e.preventDefault();
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose (see top)
        window.location.assign(`/studio/?practice=1&idea=${encodeURIComponent(text.trim())}`);
      }}
    >
      <label className="sr" htmlFor="idea">
        Your idea
      </label>
      <textarea
        id="idea"
        rows={1}
        minLength={10}
        maxLength={600}
        value={text}
        placeholder="Type your idea"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <button className="sticker sticker-pink go" type="submit" aria-label="Go: start a practice run">
        Go
      </button>
      <Tag tone="violet" size="lg">
        Then real visitors check.
      </Tag>
    </form>
  );
}

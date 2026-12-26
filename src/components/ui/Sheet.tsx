'use client';
// Everything that is not the one thing on a screen goes behind a tap: a native modal <dialog> (focus trap, Escape and
// the backdrop for free). A centred card on wide screens, a bottom sheet on phones. Owner: foundation builder.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { sticker, type Size, type Tone } from './Sticker';

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    // A click on the backdrop lands on the dialog itself (the body fills the box), so it closes the sheet.
    <dialog ref={ref} className="sheet" aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-body">
        <h2 id={id}>{title}</h2>
        {children}
        <button type="button" className={`${sticker('white', 'sm')} sheet-close`} onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}

/** A sticker that opens a sheet: the "Details" pattern, or the "Practice" sticker that explains itself. */
export function SheetButton({
  label = 'Details',
  title,
  tone = 'white',
  size = 'md',
  children,
}: {
  label?: ReactNode;
  title: ReactNode;
  tone?: Tone;
  size?: Size;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={sticker(tone, size)} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {label}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        {children}
      </Sheet>
    </>
  );
}

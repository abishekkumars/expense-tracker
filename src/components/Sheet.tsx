import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

/* ---------- background scroll lock (works on iOS, where overflow:hidden on body does not) ---------- */

let locks = 0;
let savedY = 0;

export function lockScroll() {
  if (locks++ > 0) return;
  savedY = window.scrollY;
  const b = document.body.style;
  b.position = 'fixed';
  b.top = `-${savedY}px`;
  b.left = '0';
  b.right = '0';
  b.width = '100%';
  document.body.classList.add('modal-open');
}

export function unlockScroll() {
  if (--locks > 0) return;
  locks = 0;
  const b = document.body.style;
  b.position = '';
  b.top = '';
  b.left = '';
  b.right = '';
  b.width = '';
  document.body.classList.remove('modal-open');
  window.scrollTo(0, savedY);
}

/**
 * Keeps an overlay covering exactly the visible part of the screen. When the iPhone keyboard opens,
 * the visible area shrinks, so a bottom sheet or dialog moves up above the keyboard.
 */
export function useVisualViewport(ref: React.RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = ref.current;
    if (!active || !vv || !el) return;
    const fit = () => {
      el.style.top = `${vv.offsetTop}px`;
      el.style.height = `${vv.height}px`;
      el.style.bottom = 'auto';
      const keyboard = window.innerHeight - vv.height > 120;
      el.classList.toggle('kb-open', keyboard);
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
    };
  }, [ref, active]);
}

/**
 * Centered dialog on desktop, bottom sheet on phones.
 * `dialog` makes it a small centered card on phones too (short prompts such as "Save filter").
 */
export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
  dialog
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  dialog?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    lockScroll();
    // Only text prompts get the keyboard straight away; forms open without it.
    if (dialog) ref.current?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      unlockScroll();
    };
  }, [open, dialog]);

  useVisualViewport(overlay, open);

  if (!open) return null;
  // Portal: glass ancestors (backdrop-filter) would otherwise trap a fixed overlay.
  return createPortal(
    <div className={`overlay ${dialog ? 'as-dialog' : ''}`} ref={overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet glass ${wide ? 'wide' : ''} ${dialog ? 'dialog' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="sheet-grip" aria-hidden="true" />
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close" type="button">
            <Icon name="x" />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        {footer ? <footer className="sheet-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body
  );
}

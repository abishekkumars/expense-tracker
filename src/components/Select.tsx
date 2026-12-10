import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { lockScroll, unlockScroll, useVisualViewport } from './Sheet';

export interface SelectOption {
  value: string;
  label?: string;
  hint?: string;
  /** Small colour dot shown before the label. */
  color?: string;
  icon?: ReactNode;
}

interface Props {
  value: string;
  options: Array<string | SelectOption>;
  onChange: (value: string) => void;
  /** Used as the accessible name and as the title of the phone picker. */
  label: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** Show a search box (on by default for more than 8 options). */
  searchable?: boolean;
  /** Let the user type a value that is not in the list (e.g. a new account). */
  allowCustom?: boolean;
  /** An empty choice at the top, e.g. "Any" or "None". */
  emptyLabel?: string;
  className?: string;
}

const norm = (o: string | SelectOption): SelectOption => (typeof o === 'string' ? { value: o } : o);
const isPhone = () => window.matchMedia('(max-width: 699px)').matches;

/** A modern dropdown: a popover on desktop, a bottom picker sheet on phones. */
export function Select({ value, options, onChange, label, placeholder = 'Choose…', disabled, id, searchable, allowCustom, emptyLabel, className }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [phone, setPhone] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  const opts = useMemo(() => {
    const all = options.map(norm);
    if (value && !all.some((o) => o.value === value)) all.unshift({ value });
    return emptyLabel !== undefined ? [{ value: '', label: emptyLabel }, ...all] : all;
  }, [options, value, emptyLabel]);
  const selected = opts.find((o) => o.value === value);
  const withSearch = searchable ?? (allowCustom || opts.length > 8);

  const q = query.trim().toLowerCase();
  const shown = q ? opts.filter((o) => (o.label ?? o.value).toLowerCase().includes(q) || (o.hint ?? '').toLowerCase().includes(q)) : opts;
  const custom = allowCustom && q && !opts.some((o) => (o.label ?? o.value).toLowerCase() === q) ? query.trim() : null;
  const rows: SelectOption[] = custom ? [...shown, { value: custom, label: `Use “${custom}”`, icon: <Icon name="plus" size={16} /> }] : shown;

  const place = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 220);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    if (below >= 240 || below >= above) setPos({ left, top: r.bottom + 6, width, maxHeight: Math.min(340, below) });
    else setPos({ left, bottom: window.innerHeight - r.top + 6, width, maxHeight: Math.min(340, above) });
  };

  const show = () => {
    if (disabled) return;
    const p = isPhone();
    setPhone(p);
    setQuery('');
    setActive(Math.max(0, opts.findIndex((o) => o.value === value)));
    if (!p) place();
    setOpen(true);
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus({ preventScroll: true });
  };

  const pick = (o: SelectOption) => {
    onChange(o.value);
    close();
  };

  // Phone picker: freeze the page behind it.
  useEffect(() => {
    if (!open || !phone) return;
    lockScroll();
    return unlockScroll;
  }, [open, phone]);
  useVisualViewport(layer, open && phone);

  // Desktop popover: close when the page moves under it.
  useEffect(() => {
    if (!open || phone) return;
    const onMove = (e: Event) => {
      if (list.current && e.target instanceof Node && list.current.contains(e.target)) return;
      close(false);
    };
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, phone]);

  useLayoutEffect(() => {
    if (!open) return;
    if (!phone && withSearch) searchBox.current?.focus({ preventScroll: true });
    else if (!phone) list.current?.focus({ preventScroll: true });
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
  }, [open, phone, withSearch]);

  useEffect(() => {
    list.current?.querySelector('.sel-opt.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(rows.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (rows[active]) pick(rows[active]);
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  const body = (
    <>
      {withSearch && (
        <div className="sel-search">
          <Icon name="search" size={16} />
          <input
            ref={searchBox}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder={allowCustom ? 'Search or type a new one' : 'Search'}
            aria-label={`Search ${label}`}
            enterKeyHint="done"
            autoComplete="off"
          />
        </div>
      )}
      <div className="sel-list" role="listbox" aria-label={label} tabIndex={-1} ref={list}>
        {rows.map((o, i) => {
          const isSel = o.value === value && !(custom && i === rows.length - 1);
          return (
            <button
              key={`${o.value}|${i}`}
              type="button"
              role="option"
              aria-selected={isSel}
              className={`sel-opt ${isSel ? 'on' : ''} ${i === active ? 'active' : ''}`}
              onMouseEnter={() => !phone && setActive(i)}
              onClick={() => pick(o)}
            >
              {o.icon ? <span className="sel-icon">{o.icon}</span> : o.color ? <span className="dot" style={{ background: o.color }} /> : null}
              <span className="sel-text">
                <span className={o.value === '' ? 'muted' : ''}>{o.label ?? o.value}</span>
                {o.hint && <span className="sel-hint">{o.hint}</span>}
              </span>
              {isSel && <Icon name="check" size={18} className="sel-check" />}
            </button>
          );
        })}
        {!rows.length && <p className="sel-empty">No matches</p>}
      </div>
    </>
  );

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        className={`select-btn ${open ? 'open' : ''} ${className ?? ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${selected ? (selected.label ?? selected.value) || placeholder : placeholder}`}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            show();
          }
        }}
      >
        {selected?.color && selected.value ? <span className="dot" style={{ background: selected.color }} /> : null}
        <span className={`select-value ${selected && selected.value ? '' : 'placeholder'}`}>{selected && selected.value ? (selected.label ?? selected.value) : (selected?.label ?? placeholder)}</span>
        <Icon name="down" size={18} className="select-chevron" />
      </button>
      {open &&
        createPortal(
          phone ? (
            <div className="sel-layer phone" ref={layer} onMouseDown={(e) => e.target === e.currentTarget && close()} onKeyDown={onKey}>
              <div className="sel-sheet glass" role="dialog" aria-label={label}>
                <div className="sheet-grip" aria-hidden="true" />
                <header className="sel-head">
                  <strong>{label}</strong>
                  <button className="icon-btn" onClick={() => close()} aria-label="Close" type="button">
                    <Icon name="x" />
                  </button>
                </header>
                {body}
              </div>
            </div>
          ) : (
            <div className="sel-layer" onMouseDown={(e) => e.target === e.currentTarget && close()} onKeyDown={onKey}>
              <div className="sel-pop glass" style={pos ? { left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight } : undefined}>
                {body}
              </div>
            </div>
          ),
          document.body
        )}
    </>
  );
}

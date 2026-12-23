// General widgets. They know nothing about cloth.
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

export interface MenuItem { label: string; action: () => void; disabled?: boolean; shortcut?: string }

export function MenuBar({ menus }: { menus: { label: string; items: MenuItem[] }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open === null) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !bar.current?.contains(e.target as Node)) setOpen(null);
    };
    addEventListener("pointerdown", close);
    addEventListener("keydown", close);
    return () => {
      removeEventListener("pointerdown", close);
      removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <nav className="menubar" ref={bar}>
      {menus.map((menu, i) => (
        <div key={menu.label} className="menu">
          <button aria-haspopup="menu" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}
            onPointerEnter={() => open !== null && setOpen(i)}>{menu.label}</button>
          {open === i && (
            <div role="menu" className="menu-items">
              {menu.items.map(({ label, action, disabled, shortcut }) => (
                <button role="menuitem" key={label} disabled={disabled} onClick={() => { setOpen(null); action(); }}>
                  <span>{label}</span>{shortcut && <kbd>{shortcut}</kbd>}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}

export const Toolbar = ({ children }: { children: ReactNode }) => <div role="toolbar" className="toolbar">{children}</div>;

export function ToolButton({ label, hint, pressed, disabled, primary, onClick }: {
  label: string; hint?: string; pressed?: boolean; disabled?: boolean; primary?: boolean; onClick: () => void;
}) {
  return <button className={primary ? "primary" : undefined} title={hint} aria-pressed={pressed}
    disabled={disabled} onClick={onClick}>{label}</button>;
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel"><h2>{title}</h2>{children}</section>;
}

export function Slider({ label, unit, value, min, max, step, onChange }: {
  label: string; unit: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void;
}) {
  const id = useId();
  const digits = Math.max(0, -Math.floor(Math.log10(step)));
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(e.target.valueAsNumber)} />
      <output>{value.toFixed(digits)} {unit}</output>
    </div>
  );
}

export function Checkbox({ label, hint, checked, disabled, onChange }: {
  label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="checkbox">
      <label><input type="checkbox" checked={checked} disabled={disabled} aria-describedby={hint ? id : undefined}
        onChange={(e) => onChange(e.target.checked)} />{label}</label>
      {hint && <p id={id}>{hint}</p>}
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-label={title}>
      <header><h2>{title}</h2><button aria-label="Close" onClick={() => dialog.current?.close()}>×</button></header>
      {children}
    </dialog>
  );
}

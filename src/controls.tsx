import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

export function Cells({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-15 gap-y-20 pr-3 pl-4 @four:grid-cols-4 @eight:grid-cols-8">{children}</div>;
}

const block = (selected: boolean) => `hit-area block h-18 w-full px-10 text-left leading-18 whitespace-nowrap ${selected
  ? 'bg-accent text-on-accent forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:forced-color-adjust-none'
  : 'text-accent hover:text-strong'}`;

export function BlockButton({ selected = false, pressed, onClick, children }: {
  selected?: boolean; pressed?: boolean; onClick: () => void; children: ReactNode;
}) {
  return <button type="button" aria-pressed={pressed} className={block(selected)} onClick={onClick}>{children}</button>;
}

export function FileButton({ accept, onFile, children }: { accept: string; onFile: (file: File) => void; children: ReactNode }) {
  return (
    <label className={`${block(false)} has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent`}>
      <input
        type="file" accept={accept} className="sr-only"
        onChange={({ currentTarget }) => {
          const file = currentTarget.files?.[0];
          currentTarget.value = '';
          if (file) onFile(file);
        }}
      />
      {children}
    </label>
  );
}

export function Tabs<Id extends string>({ label, tabs, active, panelId, onChoose }: {
  label: string; tabs: { id: Id; name: string }[]; active: Id; panelId: string; onChoose: (id: Id) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  function moveFocus(event: KeyboardEvent) {
    const last = tabs.length - 1, at = tabs.findIndex(({ id }) => id === active);
    const target = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    onChoose(tabs[target].id);
    list.current?.querySelectorAll<HTMLElement>('[role=tab]')[target].focus();
  }
  return (
    <div ref={list} role="tablist" aria-label={label} onKeyDown={moveFocus}>
      <Cells>
        {tabs.map(({ id, name }) => (
          <button
            key={id} type="button" role="tab" data-circuit={id} className={block(id === active)}
            aria-selected={id === active} aria-controls={panelId} tabIndex={id === active ? 0 : -1} onClick={() => onChoose(id)}
          >{name}</button>
        ))}
      </Cells>
    </div>
  );
}

export function Field({ label, value, parts, empty = false, wide = false }: {
  label: string; value: string; parts?: string; empty?: boolean; wide?: boolean;
}) {
  return (
    <dl className={`min-w-0 pl-10 wrap-anywhere ${wide ? 'col-span-2' : ''}`}>
      <dt>{label}</dt>
      <dd className={empty ? 'text-off' : 'text-accent'}>{value}</dd>
      {parts && <dd>{parts}</dd>}
    </dl>
  );
}

export function OptionList<Id extends string>({ label, options, chosen, onChoose }: {
  label: string; options: { id: Id; name: string }[]; chosen: Id; onChoose: (id: Id) => void;
}) {
  const name = useId();
  return (
    <fieldset className="col-span-2 min-w-0 pl-10">
      <legend>{label}</legend>
      <div className="flex gap-x-4">
        {options.map((option) => (
          <label
            key={option.id}
            className="hit-area text-off not-has-checked:hover:text-strong has-checked:text-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent forced-colors:has-checked:text-[Highlight]"
          >
            <input type="radio" name={name} className="sr-only" checked={option.id === chosen} onChange={() => onChoose(option.id)} />
            {option.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Toggle({ name, on, onChange }: { name: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="hit-area flex h-18 items-center gap-5 pl-10 not-has-checked:hover:text-strong has-checked:text-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
      <input
        type="checkbox" checked={on} onChange={({ currentTarget }) => onChange(currentTarget.checked)}
        className="size-10 shrink-0 appearance-none border border-accent outline-none checked:bg-accent forced-colors:appearance-auto"
      />
      {name}
    </label>
  );
}

const ARC = 'M11.35 40.45A21.3 21.3 0 1 1 32.65 40.45';
const DRAG_PIXELS = 200;

/** A knob from 0 to 1 with its value in large type above it. A double-click sets it to 0. */
export function Knob({ label, value, text, spokenText, parts, onChange }: {
  label: string; value: number; text: string; spokenText: string; parts: string; onChange: (value: number) => void;
}) {
  const last = useRef({ x: 0, y: 0, value: 0 });
  const [dragging, setDragging] = useState(false);
  const change = (next: number) => onChange(Math.min(1, Math.max(0, next)));

  const stopDrag = () => setDragging(false);
  function startDrag(event: PointerEvent<HTMLInputElement>) {
    if (event.button) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = { x: event.clientX, y: event.clientY, value };
    setDragging(true);
  }
  function drag(event: PointerEvent) {
    if (!dragging) return;
    if (!event.buttons) return stopDrag();
    const { x, y, value: from } = last.current;
    const travel = (event.clientX - x + y - event.clientY) / DRAG_PIXELS;
    const next = Math.min(1, Math.max(0, from + (event.shiftKey ? travel / 10 : travel)));
    last.current = { x: event.clientX, y: event.clientY, value: next };
    onChange(next);
  }
  function step(event: KeyboardEvent) {
    const direction = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    change(value + direction * (event.shiftKey ? 0.005 : 0.02));
  }

  return (
    <div className={`min-w-0 pl-10 ${dragging ? 'text-strong' : ''}`}>
      <span aria-hidden="true" className="block">{label}</span>
      <span aria-hidden="true" className={`block text-large ${dragging ? '' : 'text-accent'}`}>{text}</span>
      <span className="group relative mt-5 block size-44 touch-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
        <svg viewBox="0 0 44 44" aria-hidden="true" className="size-44 fill-none">
          <path d={ARC} className="stroke-line-control stroke-1 group-hover:stroke-label forced-colors:stroke-[CanvasText]" />
          <path d={ARC} pathLength="300" strokeDasharray={`${value * 300} 999`} className="stroke-accent stroke-2 forced-colors:stroke-[Highlight]" />
        </svg>
        <input
          type="range" min="0" max="1" step="any" value={value} aria-label={label} aria-valuetext={spokenText}
          className="absolute inset-0 size-full cursor-ns-resize touch-none opacity-0"
          onChange={({ currentTarget }) => change(currentTarget.valueAsNumber)} onKeyDown={step} onDoubleClick={() => onChange(0)}
          onPointerDown={startDrag} onPointerMove={drag} onPointerUp={stopDrag} onPointerCancel={stopDrag}
        />
      </span>
      <span className="mt-5 block text-label">{parts}</span>
    </div>
  );
}

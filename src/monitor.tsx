import { useEffect, useEffectEvent, useImperativeHandle, useRef, type Ref } from 'react';
import type { Reading, Stage } from './circuits.ts';
import { Cells, Field } from './controls.tsx';
import { SCOPE_SAMPLES, type Player, type StagePeaks } from './player.ts';
import { findTrigger, hasSignal, isClipping, meterFraction } from './signal.ts';

const METER_FALL_MS = 400;
const OVERLOAD_HOLD_MS = 350;

type Look = 'none' | 'on' | 'clip';
interface LiveText { show(text: string, look: Look): void }
interface Level { show(volts: number): void }

function LiveValue({ ref }: { ref: Ref<LiveText> }) {
  const element = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => ({
    show(text, look) {
      const value = element.current;
      if (!value || value.textContent === text) return;
      value.textContent = text;
      value.dataset.look = look;
    },
  }), []);
  return <dd ref={element} data-look="none" className="text-accent data-[look=clip]:text-strong data-[look=none]:text-off">None</dd>;
}

function StageLevel({ stage: { name, parts, limit }, ref }: { stage: Stage; ref: (level: Level | null) => void }) {
  const bar = useRef<HTMLDivElement>(null), text = useRef<LiveText>(null);
  useImperativeHandle(ref, () => ({
    show(volts) {
      if (bar.current) bar.current.style.scale = `1 ${meterFraction(volts, limit)}`;
      const reading = `${volts.toFixed(1)} V`;
      if (volts < 0.01) text.current?.show('None', 'none');
      else if (isClipping(volts, limit * 0.97)) text.current?.show(`Clip ${reading}`, 'clip');
      else text.current?.show(reading, 'on');
    },
  }), [limit]);
  return (
    <dl className="min-w-0 pl-10">
      <dt>{name}</dt>
      <dd aria-hidden="true" className="my-5 h-70 w-19 bg-empty forced-colors:border">
        <div ref={bar} className="size-full origin-bottom bg-accent forced-colors:bg-[Highlight] forced-colors:forced-color-adjust-none" style={{ scale: '1 0' }} />
      </dd>
      <LiveValue ref={text} />
      <dd>{parts}</dd>
    </dl>
  );
}

function Legend({ name, className }: { name: string; className: string }) {
  return (
    <div className="col-span-2 flex items-center gap-5 pl-10">
      <svg viewBox="0 0 14 2" aria-hidden="true" className={`w-14 shrink-0 ${className}`}><path d="M0 1H14" /></svg>{name}
    </div>
  );
}

function drawWave(pen: CanvasRenderingContext2D, wave: Float32Array, from: number, color: string, lineWidth: number) {
  const { width, height } = pen.canvas, points = SCOPE_SAMPLES / 2;
  pen.strokeStyle = color;
  pen.lineWidth = lineWidth;
  pen.beginPath();
  for (let i = 0; i < points; i++) pen.lineTo(i / (points - 1) * width, height / 2 - wave[from + i] * height * 0.46);
  pen.stroke();
}

/** Op-amp levels and the scope. Both are drawn outside React, in one loop that runs only while something plays. */
export function Monitor({ player, playing, stages, pad, latencySamples }: {
  player: Player; playing: boolean; stages: Stage[]; pad: Reading | null;
  /** How far the circuit's output lags its input. */
  latencySamples: number;
}) {
  const levels = useRef(new Map<Stage['key'], Level>());
  const overload = useRef<LiveText>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const waves = useRef<{ input: Float32Array<ArrayBuffer>; output: Float32Array<ArrayBuffer> }>(null);

  const drawLevels = useEffectEvent((held: StagePeaks, overloaded: boolean) => {
    for (const { key } of stages) levels.current.get(key)?.show(held[key]);
    if (overloaded) overload.current?.show('Clipping', 'clip');
    else if (stages.some(({ key, limit }) => hasSignal(held[key], limit))) overload.current?.show('Signal', 'on');
    else overload.current?.show('None', 'none');
  });
  const isOverloaded = useEffectEvent((peaks: StagePeaks) => stages.some(({ key, limit }) => isClipping(peaks[key], limit)));

  const drawScope = useEffectEvent(() => {
    const surface = canvas.current, pen = surface?.getContext('2d');
    if (!surface || !pen) return;
    const { input, output } = waves.current ??= { input: new Float32Array(SCOPE_SAMPLES), output: new Float32Array(SCOPE_SAMPLES) };
    const density = window.devicePixelRatio, style = getComputedStyle(surface);
    surface.width = Math.round(surface.clientWidth * density);
    surface.height = Math.round(surface.clientHeight * density);
    player.readScope(input, output);
    const lag = player.getState().settings.bypass ? 0 : latencySamples;
    const from = findTrigger(output, lag);
    drawWave(pen, input, from - lag, style.getPropertyValue('--color-off'), density);
    drawWave(pen, output, from, style.color, 1.5 * density);
  });

  useEffect(() => {
    if (!playing) return;
    const surface = canvas.current;
    let held: StagePeaks = { pre: 0, diff: 0, eq: 0, fader: 0 };
    let last = performance.now(), overloadedUntil = 0, frame = 0;
    const draw = (now: number) => {
      const peaks = player.takePeaks(), kept = Math.exp(Math.min(0, last - now) / METER_FALL_MS);
      last = now;
      held = {
        pre: Math.max(peaks.pre, held.pre * kept), diff: Math.max(peaks.diff, held.diff * kept),
        eq: Math.max(peaks.eq, held.eq * kept), fader: Math.max(peaks.fader, held.fader * kept),
      };
      if (isOverloaded(peaks)) overloadedUntil = now + OVERLOAD_HOLD_MS;
      drawLevels(held, now < overloadedUntil);
      drawScope();
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      drawLevels({ pre: 0, diff: 0, eq: 0, fader: 0 }, false);
      if (surface) surface.width = 0;
    };
  }, [player, playing]);

  return (
    <>
      {pad && (
        <section aria-label="Headroom at Each Op-Amp">
          <Cells>
            <Field {...pad} />
            {stages.map((stage) => (
              <StageLevel key={stage.key} stage={stage} ref={(level) => {
                if (level) levels.current.set(stage.key, level);
                else levels.current.delete(stage.key);
              }} />
            ))}
            <dl className="pl-10"><dt>Overload</dt><LiveValue ref={overload} /></dl>
          </Cells>
        </section>
      )}
      <section aria-label="Scope">
        <Cells>
          <Legend name={pad ? 'Jack Input' : 'Input'} className="stroke-off stroke-1" />
          <Legend name={pad ? 'Channel Output (U103A)' : 'Output'} className="stroke-accent stroke-2" />
        </Cells>
        <div className="relative mt-5 mr-3 ml-14 h-160">
          <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-line-faint" />
          <canvas ref={canvas} role="img" aria-label="The input and output waves while a sample plays" className="relative block size-full text-accent" />
        </div>
      </section>
    </>
  );
}

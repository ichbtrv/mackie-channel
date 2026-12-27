import { useEffect, useEffectEvent, useId, useState, useSyncExternalStore } from 'react';
import type { Quality } from '../mackie-channel-core.ts';
import bass19 from '../samples/19-bass-6a.wav';
import arabianSub from '../samples/arabian-sub-6a.wav';
import auraBass from '../samples/aura-bass-9b.wav';
import betaBass from '../samples/beta-bass-11a.wav';
import { CIRCUIT_LIST, readCircuit, stagesOf } from './circuits.ts';
import { BlockButton, Cells, Field, FileButton, Knob, OptionList, Tabs, Toggle } from './controls.tsx';
import { Modelled } from './modelled.tsx';
import { Monitor } from './monitor.tsx';
import { Player, type Track } from './player.ts';
import type { CircuitId } from './settings.ts';

const QUALITIES: { id: Quality; name: string }[] = [
  { id: 'lite', name: 'Lite' }, { id: 'eco', name: 'Eco' }, { id: 'normal', name: 'Normal' }, { id: 'high', name: 'High' },
];

const SAMPLES = [
  sample('19 Bass', bass19), sample('Arabian Sub', arabianSub), sample('Aura Bass', auraBass), sample('Beta Bass', betaBass),
];

const CIRCUIT_KEY = 'colour-model';

function sample(name: string, url: string): Track & { url: string } {
  return {
    name, url,
    async read() {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} for ${url}`);
      return response.arrayBuffer();
    },
    readProblem: `Couldn't load ${name}. Check your connection, or drop a WAV in instead.`,
  };
}

function openFile(file: File): Track {
  return { name: file.name, read: () => file.arrayBuffer(), readProblem: `Couldn't read ${file.name}. Check that the file is still there, then open it again.` };
}

function savedCircuit(): CircuitId {
  try {
    const saved = localStorage.getItem(CIRCUIT_KEY);
    return CIRCUIT_LIST.find(({ id }) => id === saved)?.id ?? 'vlzpro';
  } catch {
    return 'vlzpro';
  }
}

function saveCircuit(circuit: CircuitId) {
  try {
    localStorage.setItem(CIRCUIT_KEY, circuit);
  } catch {
    return;
  }
}

/** Takes a file dropped anywhere on the page. Returns whether one is being held over it. */
function useFileDrop(onFile: (file: File) => void) {
  const [over, setOver] = useState(false);
  const receive = useEffectEvent(onFile);
  useEffect(() => {
    const listening = new AbortController(), { signal } = listening;
    window.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      setOver(true);
    }, { signal });
    window.addEventListener('dragleave', (event) => { if (!event.relatedTarget) setOver(false); }, { signal });
    window.addEventListener('drop', (event) => {
      setOver(false);
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      event.preventDefault();
      receive(file);
    }, { signal });
    return () => listening.abort();
  }, []);
  return over;
}

export function App() {
  const [player] = useState(() => new Player({ circuit: savedCircuit(), drive: 0, quality: 'eco', bypass: false }));
  const { settings, loop, playing, pending, loaded, message } = useSyncExternalStore(player.subscribe, player.getState);
  const { circuit, drive, quality, bypass } = settings;
  useEffect(() => () => player.close(), [player]);
  const dropping = useFileDrop((file) => player.load(openFile(file)));
  const panelId = useId(), samplesId = useId();

  const { name, description, pot } = CIRCUIT_LIST.find(({ id }) => id === circuit) ?? CIRCUIT_LIST[0];
  const readings = readCircuit(circuit, drive);
  const { mixer } = readings;
  const drivePosition = (drive * 10).toFixed(1);
  const track = pending ?? loaded?.track;
  const audio = pending ? null : loaded?.buffer;
  const waiting = pending ? 'Loading' : 'None';

  return (
    <main className="mx-auto grid max-w-1200 gap-y-28 pt-24 pr-[max(16px,env(safe-area-inset-right))] pb-40 pl-[max(16px,env(safe-area-inset-left))]">
      <h1 className="sr-only">VLZ Channel Drive</h1>
      <div className="@container">
        <Tabs
          label="Circuit" tabs={CIRCUIT_LIST} active={circuit} panelId={panelId}
          onChoose={(id) => { saveCircuit(id); player.setSettings({ circuit: id }); }}
        />
      </div>

      <div id={panelId} role="tabpanel" aria-label={name} data-circuit={circuit} className="@container grid gap-y-28">
        <p className="pr-3 pl-14">{description}</p>
        <Cells>
          <Knob
            label="Drive" value={drive} text={drivePosition} parts={pot}
            spokenText={mixer ? `${drivePosition}, ${mixer.channelGain} channel gain` : drivePosition}
            onChange={(value) => player.setSettings({ drive: value })}
          />
          {mixer && <Field label="Channel Gain" value={mixer.channelGain} />}
          {mixer && <OptionList label="Quality" options={QUALITIES} chosen={quality} onChoose={(id) => player.setSettings({ quality: id })} />}
          <Field label="Auto Level" value={readings.autoLevel} />
        </Cells>
        <div className="app-wide @container grid gap-y-28">
          <section aria-labelledby={samplesId}>
            <h2 id={samplesId} className="mb-5 pl-14">Test Signal</h2>
            <Cells>
              {SAMPLES.map((item) => {
                const chosen = track?.url === item.url;
                return <BlockButton key={item.url} selected={chosen} pressed={chosen} onClick={() => player.load(item)}>{item.name}</BlockButton>;
              })}
              <FileButton accept="audio/*" onFile={(file) => player.load(openFile(file))}>Open File…</FileButton>
              <p className="col-span-full pl-10 leading-18 @four:col-span-3">{dropping ? 'Drop the file to play it.' : 'Or drop a WAV, AIFF or MP3 on the page.'}</p>
            </Cells>
          </section>
          <section aria-label="Playback" className="grid gap-y-20">
            <Cells>
              <BlockButton selected={playing} onClick={() => player.togglePlay()}>
                <svg viewBox="0 0 10 10" aria-hidden="true" className="mr-5 inline size-10 fill-current align-[-0.5px]">
                  <path d={playing ? 'M1 1H9V9H1Z' : 'M1 0L10 5L1 10Z'} />
                </svg>
                {playing ? 'Stop' : 'Play'}
              </BlockButton>
              <Toggle name="Loop" on={loop} onChange={(on) => player.setLoop(on)} />
              <Toggle name="Bypass" on={bypass} onChange={(on) => player.setSettings({ bypass: on })} />
              <p role="alert" className="col-span-full pl-10 leading-18 wrap-anywhere text-strong empty:hidden @eight:col-span-5">{message}</p>
            </Cells>
            <Cells>
              <Field wide label="Source" value={track?.name ?? 'None'} empty={!track} />
              <Field label="Length" value={audio ? `${audio.duration.toFixed(2)} s` : waiting} empty={!audio} />
              <Field label="Channels" value={audio ? (audio.numberOfChannels === 2 ? 'Stereo' : 'Mono') : waiting} empty={!audio} />
            </Cells>
          </section>
        </div>
        {mixer && <Cells>{mixer.preamp.map((reading) => <Field key={reading.label} {...reading} />)}</Cells>}
        <Monitor
          key={circuit} player={player} playing={playing} stages={stagesOf(circuit)}
          pad={mixer?.pad ?? null} latencySamples={readings.latencySamples}
        />
      </div>

      <div data-circuit={circuit}><Modelled circuit={circuit} /></div>

      <footer className="app-wide @container">
        <Cells>
          <a className="hit-area pl-10 text-accent" href="https://github.com/ichbtrv/mackie-channel">Source Code</a>
          <a className="hit-area pl-10 text-accent" href="https://github.com/johnnyhawk02/mackie-channel">Original Project</a>
        </Cells>
      </footer>
    </main>
  );
}

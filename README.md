# mackie-channel

One input channel of two Mackie mixers, the 1604-VLZ Pro and the CR1604-VLZ before it, simulated part by part and used as an overdrive. You turn one **Drive** knob, which is the channel's TRIM pot. There are three more circuits to compare it with: a Tube Screamer, a Fuzz Face and a Tweed Champ preamp.

Clipping, asymmetry and recovery come from solving the circuit for every sample, not from a waveshaper.

> The two mixers differ only in the preamp. Both match their schematics, but nothing has been compared with a real desk. [Where the parts come from, and what is assumed](docs/internals/04_circuits.md#which-mixers-these-are).

## Try it

- **In a browser:** [the Mackie channels](https://johnnyhawk02.github.io/mackie-channel/) or [every circuit](https://johnnyhawk02.github.io/mackie-channel/circuits.html). These demos are hosted by the upstream project, so they can differ from this repo.
- **In a DAW:** Colourbox VLZ and Colourbox VLZ Pro, two VST3 plugins for Macs with Apple silicon, one per mixer. Start with the [user guide](docs/user/README.md).
- **From this repo:** with Node and [pnpm](https://pnpm.io/installation) installed, run this and open the address it prints.

  ```sh
  pnpm install
  pnpm dev
  ```

## Render a file

You need [Node](docs/operations/00_development.md#prerequisites). There is nothing else to install.

```sh
node tools/render.ts samples/19-bass-6a.wav out.wav 0.6
```

The last number is Drive, from 0 to 1. This writes a 16-bit mono file at 4x oversampling and replaces `out.wav` if it exists. Set `MIXER=vlz` for the CR1604-VLZ. For the other circuits, see [Scripts](docs/internals/03_scripts.md).

`renders/` has finished examples to listen to.

## Use the core in your own code

`mackie-channel-core.ts` is a TypeScript module with no UI or Web Audio code. The only file it needs is `circuit-solver.ts`, next to it. Node 24.12 and newer run it as it is. For a browser, use a bundler that reads TypeScript, such as Vite.

```ts
import { MackieChannel } from './mackie-channel-core.ts';

const channel = new MackieChannel(48000, { quality: 'high', drive: 0.6 });
const output = channel.process(input, new Float32Array(input.length));
channel.setParams({ drive: 0.8 });
```

- **Set `quality`** to `'high'`, `'normal'`, `'eco'` or `'lite'`. Without it, or a number in `oversample`, the circuit runs with no oversampling and aliases when it clips.
- **Set `mixer`** to `'vlz'` for the CR1604-VLZ. Without it you get the 1604-VLZ Pro. It can't change once the channel is made.
- **Allow for the delay.** `channel.info().latencySamples` gives it. It is 15 samples at every quality.
- **Other options** and their defaults are in `DEFAULTS` in [the core](mackie-channel-core.ts): mic or line input, EQ, lo cut, fader and auto level.

## Docs

| To | Read |
| --- | --- |
| Install and use the plugin | [User guide](docs/user/README.md) |
| Build or change the plugin | [Plugin README](plugin/README.md) |
| Set up the project | [Local development](docs/operations/00_development.md) |
| See what is modelled, assumed and left out | [Circuits](docs/internals/04_circuits.md) |
| Compare CPU use and accuracy | [Quality settings](docs/internals/05_quality.md) |
| Find your way around the code | [Architecture](docs/internals/01_architecture.md) |
| Learn what the project is for | [Project](docs/PROJECT.md) |

## Icon

Edit `public/icons/icon.svg`, the master, then export the other files in `public/icons/` again. `icon-maskable.svg` is the version for app icons that get cropped.

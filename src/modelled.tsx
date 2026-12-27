import type { ReactNode } from 'react';
import { isMixer, type CircuitId } from './settings.ts';

const Name = ({ children }: { children: ReactNode }) => <span className="text-strong">{children}</span>;
const list = 'my-10 grid gap-y-5 pl-20';

const PREAMPS = {
  vlzpro: (
    <ol className={`${list} list-decimal`}>
      <li><Name>Line jack J68</Name>: C142/C126, 5K62 series (R220/R212), 1K50 shunt (R197/R168) and the phantom feed resistors R523/R524, a −14.9 dB pad, driven unbalanced.</li>
      <li><Name>Preamp</Name>: Q24/Q8 2SA1084 input pair (Ebers-Moll with Early effect), Q63/Q64/Q80 MMBT4403 current sources and reference, D80 1N4148 bias string, servo amps U17A/U25A, and the gain leg C1 1000 µF + trim + R1 3.32 Ω.</li>
      <li><Name>U33A</Name> differential amp (R492/R425/R370/R482).</li>
      <li><Name>Main board coupling</Name> C94/R167, C121/R137, and the <Name>lo cut</Name> U104A when switched in.</li>
    </ol>
  ),
  vlz: (
    <ol className={`${list} list-decimal`}>
      <li><Name>Line jack J103</Name>: C109/C110, 10K series (R114/R115), 1K30 shunt (R166/R146) and the phantom feed resistors R102/R101, a −20.1 dB pad, driven unbalanced.</li>
      <li><Name>Preamp</Name>: Q103/Q104 2SA1084 input pair, each with an IMBTA06 (Q101/Q102) carrying most of its current, fed through R106/R107 2K49, and the gain leg trim + C103 470 µF + R108 4.7 Ω.</li>
      <li><Name>U101A</Name> NJM4560, which subtracts the two sides' currents (R109/R145, R105/R110).</li>
      <li><Name>Coupling</Name> C104/R111, C121/R137, and the <Name>lo cut</Name> U104A when switched in.</li>
    </ol>
  ),
};

const COLOUR_CIRCUITS = {
  ts808: <><Name>Tube Screamer (TS808)</Name>: 2SC1815 input buffer, JRC4558 non-inverting clipper with 1N914 diodes in the feedback, the 4K7 + 47 nF high-pass that gives the mid hump, tone stage at noon, output buffer. Drive is the 500K DRIVE pot.</>,
  fuzz: <><Name>Fuzz Face</Name>: two AC128 germanium PNPs on 9 V positive ground, 100K DC feedback, 1K FUZZ pot with its 20 µF cap, fed from a passive pickup through a 250K volume pot. Drive turns the FUZZ pot and the guitar volume up together, which is how a Fuzz Face cleans up and breaks up.</>,
  tweed: <><Name>Tweed Champ (Fender 5F1 preamp)</Name>: two 12AX7 triode stages (Koren model with grid current) on 250 V, 100K plates, 1K5 cathodes, the 1M VOLUME pot between them, into the 6V6 grid with its grid-current clamp. Drive is the VOLUME pot. The 6V6 power stage and output transformer are not modelled.</>,
};

/** What the simulation of a circuit covers, and what it assumes or leaves out. */
export function Modelled({ circuit }: { circuit: CircuitId }) {
  return (
    <details className="pr-3 pl-14">
      <summary className="hit-area w-fit text-accent hover:text-strong">What Is Modelled</summary>
      <div className="mt-10 grid max-w-600 gap-y-10 wrap-anywhere">
        {isMixer(circuit) ? (
          <>
            <p>Every stage is a netlist of the parts in one input channel of a Mackie mixer, the 1604-VLZ Pro or the CR1604-VLZ before it, solved sample by sample as a nonlinear circuit (nodal analysis with Newton iteration). Nothing is a waveshaper: clipping, rail sticking and recovery come out of the transistors and op-amps. Only the preamp differs between the two mixers.</p>
            {PREAMPS[circuit]}
            <p>Then, on both mixers:</p>
            <ul className={`${list} list-disc`}>
              <li><Name>EQ</Name>: the full mid (U101A/B with R120/R121 and C114/C115) and the hi/low Baxandall around U105A, set flat.</li>
              <li><Name>Fader at U</Name>: R107 wiper into U103A, gain 1 + 1K1/510.</li>
            </ul>
            <p>Each level is an op-amp's peak output in volts. Its bar covers 30 dB and is full at the most the op-amp can swing on the ±16 V supply.</p>
            <p>Op-amps are a macromodel built from datasheet figures: gain-bandwidth, open-loop gain, output swing and output resistance. Parts whose effect is above 90 kHz (small compensation caps, the Pro's L1) are left out.</p>
            <p>Quality picks how hard the model works. High runs the whole circuit at 4x oversampling, as the offline renders do; Normal at 3x and Eco at 2x, which use less CPU but alias more on bright, heavily driven sounds. Lite is not the circuit: it is a formula of the preamp's gain, the gain leg's bass shelf and the preamp's rail clip. It is about 100 times cheaper and close at low and mid Drive, but not at full Drive.</p>
            <p>0 dBFS is taken as +18 dBu. That, the 2SA1084 saturation current, the trim pot's taper and the op-amp output resistance are assumptions.</p>
          </>
        ) : (
          <>
            <p>Each circuit is a netlist of the real parts, solved sample by sample with the same nonlinear circuit solver as the Mackie channel. Nothing is a waveshaper.</p>
            <p>{COLOUR_CIRCUITS[circuit]}</p>
            <p>0 dBFS is taken as 1 V peak at the pedal or amp input (a hot pickup).</p>
          </>
        )}
        <p>Auto level keeps the loudness about where the dry signal was, so you can switch circuits and compare tone rather than volume.</p>
        <p>Values that are not in a service manual or a datasheet are assumed. <a className="text-accent underline hover:text-strong" href="https://github.com/ichbtrv/mackie-channel/blob/main/docs/internals/04_circuits.md">See the parts, sources and assumptions</a>.</p>
      </div>
    </details>
  );
}

/*
 * TwoLaneSolver.h
 *
 * The left and right Mackie of a stereo track, solved together: one side in each half of a two-lane
 * SIMD register (docs/internals/adr/0002-solve-stereo-together.md). Each side does the operations of
 * circuit-solver.ts in the same order as a circuit of its own, so its output is the same bit for bit.
 * A change to that solver has to be made here too. No JUCE in here.
 *
 * On a processor without this code (COLOURBOX_TWO_LANES in JsMath.h) the sides run one after the other.
 */
#pragma once

#include "MackieChannelCore.h"

namespace mackie
{

class TwoLaneCircuit;

// Two channels with the same settings, at the same Drive. They own all the state between calls,
// so anything else can be done to them there. process allocates only where MackieChannel's does:
// when mic or loCut changed.
class StereoMackie
{
public:
    StereoMackie (MackieChannel& left, MackieChannel& right);
    ~StereoMackie();
    void process (const float* const* in, float* const* out, int n);

private:
    void prepare();
    MackieChannel &left, &right;
    std::unique_ptr<TwoLaneCircuit> A, B, C;
};

} // namespace mackie

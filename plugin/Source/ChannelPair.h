/*
 * ChannelPair.h
 *
 * One circuit per channel of a mono or stereo bus, sharing the same settings.
 * Core is MackieChannel or ColourCircuit. No JUCE in here.
 * Two Mackies are solved together (TwoLaneSolver.h). Two colour circuits run one after the other.
 */
#pragma once

#include "ColourCircuitsCore.h"
#include "TwoLaneSolver.h"

#include <algorithm>
#include <cmath>
#include <memory>

namespace mackie
{

// Runs two circuits that have the same settings and Drive, each on its own input
template <typename Core>
struct BothSides
{
    Core &left, &right;
    BothSides (Core& l, Core& r) : left (l), right (r) {}
    void process (const float* const* in, float* const* out, int n) { left.process (in[0], out[0], n); right.process (in[1], out[1], n); }
};
template <>
struct BothSides<MackieChannel> : StereoMackie { using StereoMackie::StereoMackie; };

// While left and right are identical only the left circuit runs and its output is copied.
// When they start to differ, the right circuit becomes a copy of the left one and runs too, so
// each output is, bit for bit, what a circuit of its own would give, until a live rejoin.
// Nothing here allocates after construction.
template <typename Core>
class ChannelPair
{
public:
    // Live, the right circuit stops again once the inputs are identical and the outputs have been
    // within this of each other (-132 dBFS) for a second. So the switch adds a step of at most this.
    // It doesn't bound how far the right output is from a circuit of its own later on.
    static constexpr float rejoinWithin = 1.0f / (1 << 22);

    // channels: 1 or 2
    template <typename Settings>
    ChannelPair (double sampleRate, const Settings& s, int channels)
        : left (std::make_unique<Core> (sampleRate, s)),
          right (channels > 1 ? std::make_unique<Core> (sampleRate, s) : nullptr),
          both (right ? std::make_unique<BothSides<Core>> (*left, *right) : nullptr),
          rejoinAfter (sampleRate) {}

    template <typename Settings>
    void setParams (const Settings& s) { left->setParams (s); if (right) right->setParams (s); }

    // live playback, not an offline bounce
    void setLive (bool l) { live = l; }

    // in and out hold one pointer per channel, and out must not overlap in
    void process (const float* const* in, float* const* out, int n)
    {
        const bool sameInput = right && std::equal (in[0], in[0] + n, in[1]);
        if (right && linked && ! sameInput) { right->copyStateFrom (*left); linked = false; agreed = 0; }
        if (! right) { left->process (in[0], out[0], n); return; }
        if (linked) { left->process (in[0], out[0], n); std::copy (out[0], out[0] + n, out[1]); return; }
        both->process (in, out, n);
        const auto close = [] (float a, float b) { return std::abs (a - b) <= rejoinWithin; };
        agreed = live && sameInput && std::equal (out[0], out[0] + n, out[1], close) ? agreed + n : 0;
        linked = agreed >= rejoinAfter;
    }

    // Continue from another pair's circuit states: the same settings at another Quality
    void takeStateFrom (const ChannelPair& o)
    {
        linked = o.linked; agreed = 0;
        left->takeStateFrom (*o.left);
        if (right && ! linked) right->takeStateFrom (*o.right);
    }

    double latencySamples() const { return left->latencySamples(); }

private:
    std::unique_ptr<Core> left, right;
    std::unique_ptr<BothSides<Core>> both;
    bool linked = true;     // one circuit serves both channels
    bool live = false;
    double agreed = 0;      // samples the outputs have been this close
    double rejoinAfter;
};

} // namespace mackie

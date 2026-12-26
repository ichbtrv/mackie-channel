// Runs a VST3 like a host would and saves its output, for the null
// test against the JS model (see nulltest.sh).
//   vst3null in.f32 out.f32 <sampleRate> <drive> [block=512] [drive2 at-sample]
// VST3=path/to/Colourbox VLZ.vst3 (required) picks the plugin.
// QUALITY=lite|eco|normal|high sets the Quality choice (unset: the plugin's default).
// CIRCUIT=mackie|ts808|fuzz|tweed sets the Circuit choice (unset: the plugin's default).
// SWITCH=sample:circuit:quality[,...] changes both in mid-stream, in order (choice indices 0 to 3).
// The input goes to both channels of a stereo bus; the output is the left channel
// with the reported latency trimmed off. For more than that:
//   RIGHT=in.f32      another input for the right channel, as long as the left one
//   OUT_RIGHT=out.f32 save the right output too
//   CHANNELS=1        a mono bus
// With the same input on both sides, it fails if the two outputs differ.
#include <juce_audio_processors/juce_audio_processors.h>
#include <cstdio>
#include <cstdlib>
#include <vector>

static std::vector<float> readRaw (const char* path)
{
    std::vector<float> x; FILE* f = std::fopen (path, "rb");
    if (f == nullptr) { std::fprintf (stderr, "can't open %s\n", path); std::exit (1); }
    float b; while (std::fread (&b, 4, 1, f) == 1) x.push_back (b);
    std::fclose (f); return x;
}

static void writeRaw (const char* path, const float* x, size_t n)
{
    FILE* f = std::fopen (path, "wb");
    if (f == nullptr) { std::fprintf (stderr, "can't write %s\n", path); std::exit (1); }
    std::fwrite (x, 4, n, f); std::fclose (f);
}

int main (int argc, char** argv)
{
    juce::ScopedJuceInitialiser_GUI init;
    if (argc < 5) { std::fprintf (stderr, "usage: vst3null in.f32 out.f32 sr drive [block] [drive2 at]\n"); return 1; }
    const char* rightPath = std::getenv ("RIGHT");
    const char* outRight = std::getenv ("OUT_RIGHT");
    const char* channelsText = std::getenv ("CHANNELS");
    const int channels = channelsText != nullptr ? std::atoi (channelsText) : 2;
    if (channels != 1 && channels != 2) { std::fprintf (stderr, "unknown CHANNELS %s. Use 1 or 2.\n", channelsText); return 1; }
    if (channels == 1 && (rightPath != nullptr || outRight != nullptr)) { std::fprintf (stderr, "RIGHT and OUT_RIGHT need CHANNELS=2\n"); return 1; }
    const std::vector<float> x = readRaw (argv[1]);
    const std::vector<float> in[2] = { x, rightPath != nullptr ? readRaw (rightPath) : x };
    if (in[1].size() != x.size()) { std::fprintf (stderr, "%s and %s differ in length\n", argv[1], rightPath); return 1; }
    const juce::StringArray switches = juce::StringArray::fromTokens (juce::String (std::getenv ("SWITCH")), ",", "");
    const double sr = std::atof (argv[3]);
    const float drive = (float) std::atof (argv[4]);
    const int block = argc > 5 ? std::atoi (argv[5]) : 512;
    const float drive2 = argc > 7 ? (float) std::atof (argv[6]) : -1.0f;
    const long at = argc > 7 ? std::atol (argv[7]) : -1;

    juce::AudioPluginFormatManager fm;
    fm.addFormat (new juce::VST3PluginFormat());
    const char* vst3Path = std::getenv ("VST3");
    if (vst3Path == nullptr) { std::fprintf (stderr, "set VST3 to the path of the .vst3 to test\n"); return 1; }
    const auto path = juce::File::getCurrentWorkingDirectory().getChildFile (juce::String::fromUTF8 (vst3Path)).getFullPathName();
    juce::OwnedArray<juce::PluginDescription> types;
    juce::VST3PluginFormat vst3;
    vst3.findAllTypesForFile (types, path);
    if (types.isEmpty()) { std::fprintf (stderr, "no plugin at %s\n", path.toRawUTF8()); return 1; }
    juce::String err;
    auto plugin = fm.createPluginInstance (*types[0], sr, block, err);
    if (! plugin) { std::fprintf (stderr, "load failed: %s\n", err.toRawUTF8()); return 1; }
    const auto layout = juce::AudioChannelSet::canonicalChannelSet (channels);
    if (! plugin->setBusesLayout ({ { layout }, { layout } })) { std::fprintf (stderr, "the plugin refused a %d-channel bus\n", channels); return 1; }
    plugin->setRateAndBufferSizeDetails (sr, block);
    auto* param = plugin->getParameters()[0];
    param->setValue (drive);
    if (const char* qn = std::getenv ("QUALITY"))
    {
        const juce::StringArray names { "lite", "eco", "normal", "high" };
        const int qi = names.indexOf (qn);
        if (qi < 0) { std::fprintf (stderr, "unknown QUALITY %s\n", qn); return 1; }
        plugin->getParameters()[1]->setValue ((float) qi / 3.0f);
    }
    if (const char* cn = std::getenv ("CIRCUIT"))
    {
        const juce::StringArray names { "mackie", "ts808", "fuzz", "tweed" };
        const int ci = names.indexOf (cn);
        if (ci < 0) { std::fprintf (stderr, "unknown CIRCUIT %s\n", cn); return 1; }
        plugin->getParameters()[2]->setValue ((float) ci / 3.0f);
    }
    // offline (a bounce) unless LIVE=1: live, the Mackie at High steps down to Normal when it is overloaded
    plugin->setNonRealtime (std::getenv ("LIVE") == nullptr);
    plugin->prepareToPlay (sr, block);
    const int latency = plugin->getLatencySamples();

    const size_t total = x.size() + (size_t) latency;
    std::vector<float> y[2] { std::vector<float> (total, 0.0f), std::vector<float> (total, 0.0f) };
    juce::AudioBuffer<float> buf (channels, block);
    int nextSwitch = 0, pumped = 0;
    juce::MidiBuffer midi;
    bool switched = false;
    const auto t0 = juce::Time::getMillisecondCounterHiRes();
    for (size_t s = 0; s < total; s += (size_t) block)
    {
        if (at >= 0 && ! switched && (long) s >= at) { param->setValue (drive2); switched = true; }
        if (nextSwitch < switches.size() && (long) s >= switches[nextSwitch].getLargeIntValue())
        {
            const auto fields = juce::StringArray::fromTokens (switches[nextSwitch++], ":", "");
            if (fields.size() != 3) { std::fprintf (stderr, "SWITCH needs sample:circuit:quality\n"); return 1; }
            plugin->getParameters()[2]->setValue ((float) fields[1].getIntValue() / 3.0f);
            plugin->getParameters()[1]->setValue ((float) fields[2].getIntValue() / 3.0f);
        }
        const int n = (int) std::min ((size_t) block, total - s);
        buf.setSize (channels, n, false, false, true);
        for (int c = 0; c < channels; c++)
            for (int i = 0; i < n; i++) buf.setSample (c, i, s + i < x.size() ? in[c][s + i] : 0.0f);
        plugin->processBlock (buf, midi);
        for (int c = 0; c < channels; c++)
            for (int i = 0; i < n; i++) y[c][s + i] = buf.getSample (c, i);
        // the host's parameter change reaches the plugin in a block; the plugin's timer then builds the new circuit
        if (switches.size() > 0) juce::MessageManager::getInstance()->runDispatchLoopUntil (nextSwitch > pumped ? 500 : 0);
        pumped = nextSwitch;
    }
    const double secs = (juce::Time::getMillisecondCounterHiRes() - t0) / 1000.0;
    std::fprintf (stderr, "latency %d, %.3fx realtime\n", latency, secs / (x.size() / sr));
    plugin->releaseResources();
    writeRaw (argv[2], y[0].data() + latency, x.size());
    if (outRight != nullptr) writeRaw (outRight, y[1].data() + latency, x.size());
    if (channels == 2 && in[0] == in[1] && y[0] != y[1]) { std::fprintf (stderr, "same input on both sides, but the outputs differ\n"); return 1; }
    return 0;
}

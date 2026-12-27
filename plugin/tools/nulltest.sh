#!/bin/sh
# Null test: both VST3s in plugin/build against the JS model, on the four bass samples.
#   plugin/tools/nulltest.sh            (after building vst3null, ColourboxVLZ_VST3 and ColourboxVLZPro_VST3)
# For each plugin, sample, Quality preset and Drive setting it renders the JS core (raw
# float32) and the VST3 through a host, and prints the residual a - b.
# To run part of it, or several parts side by side:
#   MIXERS="vlz vlzpro"  SAMPLES="19-bass-6a ..."  PARTS="mono stereo rejoin"
#   mono: the same input on both sides. stereo: different sides, a mono bus, and Circuit and Quality changes.
#   rejoin: live. The sides become the same again and one circuit takes over. It stops with an error if that
#   never happens or adds a step over -132 dBFS. The right side then isn't exact against a mono bus, and
#   that residual has no fixed limit (plugin/README.md).
# BUILD and CONFIG pick another build folder and configuration (default plugin/build and Release).
set -e
here=$(cd "$(dirname "$0")" && pwd)
repo="$here/../.."
build="${BUILD:-$here/../build}"
config="${CONFIG:-Release}"
host="$build/vst3null_artefacts/$config/vst3null"
vlz="$build/ColourboxVLZ_artefacts/$config/VST3/Colourbox VLZ.vst3"
vlzpro="$build/ColourboxVLZPro_artefacts/$config/VST3/Colourbox VLZ Pro.vst3"
mixers="${MIXERS:-vlzpro vlz}"
samples="${SAMPLES:-$(cd "$repo/samples" && ls *.wav | sed 's/\.wav$//')}"
parts="${PARTS:-mono stereo rejoin}"
for part in $parts; do
  case $part in mono|stereo|rejoin) ;; *) echo "unknown PARTS $part. Use mono, stereo or rejoin." >&2; exit 1;; esac
done
[ -e "$host" ] || { echo "missing $host: build vst3null first (plugin/README.md)" >&2; exit 1; }
for MIXER in $mixers; do
  case $MIXER in vlz) built="$vlz";; vlzpro) built="$vlzpro";; *) echo "unknown MIXERS $MIXER. Use vlz, vlzpro or both." >&2; exit 1;; esac
  [ -e "$built" ] || { echo "missing $built: build ColourboxVLZ_VST3 and ColourboxVLZPro_VST3 first (plugin/README.md)" >&2; exit 1; }
done
node "$repo/tools/taps.ts"
tmp=$(mktemp -d "${TMPDIR:-/tmp}/colourbox-null.XXXXXX"); trap 'rm -rf "$tmp"' EXIT

# host in.f32 out.f32 ...: runs the plugin, and shows what it said only if it failed
run_host() { "$host" "$@" 2>"$tmp/host.log" || { cat "$tmp/host.log" >&2; exit 1; }; }
residual() { node "$here/compare.ts" "$1" "$2"; }

mono_part() {
  for q in high normal eco lite; do
    for d in 0 0.15 0.3 0.6 1; do
      sr=$(node "$here/jsrender.ts" "$wav" "$tmp/in.f32" "$tmp/js.f32" $d $q 512)
      QUALITY=$q run_host "$tmp/in.f32" "$tmp/vst.f32" $sr $d 512
      printf '%-6s %-16s %-6s drive %-4s  ' $MIXER "$name" "$q" "$d"; residual "$tmp/js.f32" "$tmp/vst.f32"
    done
    # Drive moved mid-sample (block-aligned), so the 30 ms glide is tested too
    sr=$(node "$here/jsrender.ts" "$wav" "$tmp/in.f32" "$tmp/js.f32" 0.1 $q 512 0.8 10240)
    QUALITY=$q run_host "$tmp/in.f32" "$tmp/vst.f32" $sr 0.1 512 0.8 10240
    printf '%-6s %-16s %-6s 0.1->0.8   ' $MIXER "$name" "$q"; residual "$tmp/js.f32" "$tmp/vst.f32"
  done
  # the colour circuits: 4x in High, 2x in Normal, the formula version in Lite (Drive values a float holds exactly)
  for c in ts808 fuzz tweed; do
    for q in high normal lite; do
      os=4; [ $q = normal ] && os=2; [ $q = lite ] && os=lite
      for d in 0 0.25 0.5 0.75 1; do
        sr=$(CIRCUIT=$c node "$here/jsrender.ts" "$wav" "$tmp/in.f32" "$tmp/js.f32" $d $os 512)
        CIRCUIT=$c QUALITY=$q run_host "$tmp/in.f32" "$tmp/vst.f32" $sr $d 512
        printf '%-6s %-16s %-6s %-6s drive %-4s  ' $MIXER "$name" $c $q "$d"; residual "$tmp/js.f32" "$tmp/vst.f32"
      done
    done
  done
}

# stereo_case <label> <drive settings...>: $tmp/l.f32 and $tmp/r.f32 through a stereo bus, and the left
# one through a mono bus, each against the JS model of one channel on its own
stereo_case() {
  label=$1; shift
  drive=$1; shift
  if [ $c = mackie ]; then unset jscircuit; os=$q
  else jscircuit=$c; os=2; [ $q = high ] && os=4; [ $q = lite ] && os=lite; fi
  for side in l r; do
    SR=$sr ${jscircuit:+env CIRCUIT=$jscircuit} node "$here/jsrender.ts" "$tmp/$side.f32" "$tmp/in.f32" "$tmp/js.$side.f32" "$drive" $os 512 "$@" >/dev/null
  done
  CIRCUIT=$c QUALITY=$q RIGHT="$tmp/r.f32" OUT_RIGHT="$tmp/vst.r.f32" run_host "$tmp/l.f32" "$tmp/vst.l.f32" $sr "$drive" 512 "$@"
  CIRCUIT=$c QUALITY=$q CHANNELS=1 run_host "$tmp/l.f32" "$tmp/vst.mono.f32" $sr "$drive" 512 "$@"
  for out in "left l l" "right r r" "mono-bus l mono"; do
    set -- $out
    printf '%-6s %-16s %-6s %-6s %-6s %-8s ' $MIXER "$name" $c $q "$label" $1; residual "$tmp/js.$2.f32" "$tmp/vst.$3.f32"
  done
}

stereo_part() {
  # a new track, with nothing set, is the Mackie at Eco
  sr=$(node "$here/jsrender.ts" "$wav" "$tmp/in.f32" "$tmp/js.f32" 0.25 eco 512)
  run_host "$tmp/in.f32" "$tmp/vst.f32" $sr 0.25 512
  printf '%-6s %-16s defaults                       ' $MIXER "$name"; residual "$tmp/js.f32" "$tmp/vst.f32"
  for c in mackie ts808 fuzz tweed; do
    for q in high normal eco lite; do
      sr=$(node "$here/stereoinput.ts" "$wav" own "$tmp/l.f32" "$tmp/r.f32")
      stereo_case own 0.5
      # beta-bass-11a on the CR1604-VLZ makes the solver sub-step here, on each side, with Drive still and moving
      if [ $c = mackie ] && [ $q = eco ]; then stereo_case sub 1 0.9375 61440; fi
      sr=$(node "$here/stereoinput.ts" "$wav" split "$tmp/l.f32" "$tmp/r.f32")
      stereo_case split 0.125 0.75 10240
    done
  done
  # Circuit and Quality changes, against the same changes on a mono bus: before the sides part, while
  # they differ, one block later (in mid-crossfade), and once they are the same again
  export SWITCH=5120:1:2,15360:0:3,15872:2:1,20480:0:0,20992:0:1,40960:3:3
  RIGHT="$tmp/r.f32" OUT_RIGHT="$tmp/vst.r.f32" run_host "$tmp/l.f32" "$tmp/vst.l.f32" $sr 0.5 512
  for side in l r; do CHANNELS=1 run_host "$tmp/$side.f32" "$tmp/mono.$side.f32" $sr 0.5 512; done
  unset SWITCH
  for out in "left l" "right r"; do
    set -- $out
    printf '%-6s %-16s changes %-22s ' $MIXER "$name" $1; residual "$tmp/mono.$2.f32" "$tmp/vst.$2.f32"
  done
}

rejoin_part() {
  sr=$(node "$here/stereoinput.ts" "$wav" rejoin "$tmp/l.f32" "$tmp/r.f32")
  export LIVE=1 QUALITY=eco
  for c in mackie ts808 fuzz tweed; do
    CIRCUIT=$c RIGHT="$tmp/r.f32" OUT_RIGHT="$tmp/vst.r.f32" run_host "$tmp/l.f32" "$tmp/vst.l.f32" $sr 0.5 512
    for side in l r; do CIRCUIT=$c CHANNELS=1 run_host "$tmp/$side.f32" "$tmp/mono.$side.f32" $sr 0.5 512; done
    printf '%-6s %-16s %-6s rejoin left             ' $MIXER "$name" $c; residual "$tmp/mono.l.f32" "$tmp/vst.l.f32"
    printf '%-6s %-16s %-6s rejoin right (not -inf) ' $MIXER "$name" $c; residual "$tmp/mono.r.f32" "$tmp/vst.r.f32"
    printf '%-6s %-16s %-6s rejoin switch           ' $MIXER "$name" $c
    node "$here/rejoinstep.ts" "$tmp/l.f32" "$tmp/r.f32" "$tmp/vst.l.f32" "$tmp/vst.r.f32" $sr
  done
  unset LIVE QUALITY
}

for MIXER in $mixers; do
  export MIXER
  if [ $MIXER = vlz ]; then VST3="$vlz"; else VST3="$vlzpro"; fi
  export VST3
  for name in $samples; do
    wav="$repo/samples/$name.wav"
    for part in $parts; do ${part}_part; done
  done
done

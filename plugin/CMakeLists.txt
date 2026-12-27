# Colourbox VLZ and Colourbox VLZ Pro: the circuit models in ../mackie-channel-core.ts as two VST3s
# from one source. They differ only in identity and in which mixer the Mackie circuit is.
#
#   cmake -S plugin -B plugin/build -DCMAKE_BUILD_TYPE=Release
#   cmake --build plugin/build --target ColourboxVLZ_VST3 ColourboxVLZPro_VST3 -j8
#
# The build installs nothing. Add -DCOLOURBOX_INSTALL=ON to also copy each VST3 it builds to your plug-ins folder.
#
# JUCE is read from ~/Developer/Plugins/JUCE (JUCE 8.0.10); pass -DJUCE_DIR=... for another copy.
cmake_minimum_required(VERSION 3.22)

project(Colourbox VERSION 1.5.0)

set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "")
set(CMAKE_OSX_ARCHITECTURES "arm64" CACHE STRING "")
set(CMAKE_CXX_STANDARD 17)

set(JUCE_DIR "$ENV{HOME}/Developer/Plugins/JUCE" CACHE PATH "JUCE source folder")
add_subdirectory(${JUCE_DIR} juce)

# The circuit core rounds like JS only without fused multiply-adds
# (JsMath.cpp sets its own contraction with a pragma).
add_library(MackieCore STATIC Source/MackieChannelCore.cpp Source/ColourCircuitsCore.cpp Source/TwoLaneSolver.cpp Source/JsMath.cpp)
target_compile_options(MackieCore PRIVATE -O3 -ffp-contract=off -fno-fast-math)
target_include_directories(MackieCore PUBLIC Source)
# the plugin is a shared library, so the core it links in must be position independent
set_target_properties(MackieCore PROPERTIES POSITION_INDEPENDENT_CODE ON)

option(COLOURBOX_INSTALL "Copy each VST3 to ~/Library/Audio/Plug-Ins/VST3/Johnny Hawk after each build" OFF)

# The pictures beside the knob: web/graphics.html (built by web/src/make-graphics.py) and three.js,
# shown in a web view and served from the plugin itself, so they work offline.
juce_add_binary_data(ColourboxWeb SOURCES web/graphics.html web/three.module.min.js)

# colourbox_plugin(<target> NAME <product name> CODE <plugin code> BUNDLE_ID <id> MIXER <VlzPro|Vlz>)
# Codes and bundle ids are permanent: saved projects find the plugin by them. Never use Vlzd, Vlzs,
# com.johnny.vlzchanneldrive or com.johnny.vlzchanneldrivestereo, which belong to older plugins.
function(colourbox_plugin target)
    cmake_parse_arguments(PARSE_ARGV 1 arg "" "NAME;CODE;BUNDLE_ID;MIXER" "")
    juce_add_plugin(${target}
        VERSION 1.5.0
        COMPANY_NAME "Johnny"
        BUNDLE_ID "${arg_BUNDLE_ID}"
        PLUGIN_MANUFACTURER_CODE Jhny
        PLUGIN_CODE ${arg_CODE}
        PRODUCT_NAME "${arg_NAME}"
        ICON_BIG "${CMAKE_CURRENT_SOURCE_DIR}/../public/icons/icon-1024.png"
        IS_SYNTH FALSE
        NEEDS_MIDI_INPUT FALSE
        NEEDS_MIDI_OUTPUT FALSE
        IS_MIDI_EFFECT FALSE
        EDITOR_WANTS_KEYBOARD_FOCUS FALSE
        COPY_PLUGIN_AFTER_BUILD ${COLOURBOX_INSTALL}
        VST3_COPY_DIR "$ENV{HOME}/Library/Audio/Plug-Ins/VST3/Johnny Hawk"
        VST3_CATEGORIES Fx Distortion
        FORMATS VST3 Standalone)

    target_sources(${target} PRIVATE Source/PluginProcessor.cpp Source/PluginEditor.cpp)

    target_compile_definitions(${target} PUBLIC
        COLOURBOX_MIXER=${arg_MIXER}
        JUCE_WEB_BROWSER=1
        JUCE_USE_CURL=0
        JUCE_VST3_CAN_REPLACE_VST2=0)

    target_link_libraries(${target}
        PRIVATE
            MackieCore
            ColourboxWeb
            juce::juce_audio_utils
            juce::juce_gui_extra
        PUBLIC
            juce::juce_recommended_config_flags
            juce::juce_recommended_lto_flags
            juce::juce_recommended_warning_flags)

    # Renders the editor to a PNG without a host: snapshot out.png
    juce_add_console_app(${target}_snapshot PRODUCT_NAME "${target}_snapshot")
    target_sources(${target}_snapshot PRIVATE tools/snapshot.cpp Source/PluginProcessor.cpp Source/PluginEditor.cpp)
    target_compile_definitions(${target}_snapshot PRIVATE JucePlugin_Name="${arg_NAME}" COLOURBOX_MIXER=${arg_MIXER} JUCE_WEB_BROWSER=1 JUCE_USE_CURL=0)
    target_link_libraries(${target}_snapshot PRIVATE MackieCore ColourboxWeb juce::juce_audio_utils juce::juce_gui_extra juce::juce_recommended_config_flags)
endfunction()

colourbox_plugin(ColourboxVLZ NAME "Colourbox VLZ" CODE Cbvz BUNDLE_ID com.johnny.colourboxvlz MIXER Vlz)
colourbox_plugin(ColourboxVLZPro NAME "Colourbox VLZ Pro" CODE Cbvp BUNDLE_ID com.johnny.colourboxvlzpro MIXER VlzPro)

# Null-test tools (README.md): the core on its own, and a host that runs a built VST3.
add_executable(corerender tools/corerender.cpp)
target_link_libraries(corerender PRIVATE MackieCore)

juce_add_console_app(vst3null PRODUCT_NAME "vst3null")
target_sources(vst3null PRIVATE tools/vst3null.cpp)
target_compile_definitions(vst3null PRIVATE JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_PLUGINHOST_VST3=1 JUCE_MODAL_LOOPS_PERMITTED=1)
target_link_libraries(vst3null PRIVATE juce::juce_audio_processors juce::juce_recommended_config_flags)

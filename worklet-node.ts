/**
 * Opens an AudioContext and runs an AudioWorklet processor in it, with one stereo output.
 * If that fails, it closes the context and throws an Error whose message, shown to the user, says why and what to do.
 * @param moduleUrl the worklet file's `?worker&url` import
 * @param processorName the name that file registers
 */
export async function openWorkletNode(moduleUrl: string, processorName: string) {
  const ctx = new AudioContext();
  try {
    if (!ctx.audioWorklet) {
      throw new Error(isSecureContext
        ? 'This browser has no AudioWorklet, which runs the circuit. Update the browser, or open the page in another one.'
        : 'Browsers run the circuit only over HTTPS or on localhost. Open the page from one of those.');
    }
    await ctx.audioWorklet.addModule(moduleUrl).catch((cause: Error) => {
      throw new Error(`The circuit didn't load (${cause.message}). Check your connection and reload the page.`, { cause });
    });
    return { ctx, node: new AudioWorkletNode(ctx, processorName, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }) };
  } catch (err) {
    await ctx.close();
    throw err;
  }
}

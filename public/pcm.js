// Forward short mono blocks off the render thread. The node emits silence.
class PannaInput extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) this.port.postMessage(channel);
    return true;
  }
}
registerProcessor("panna-input", PannaInput);

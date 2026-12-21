/* eslint-disable complexity, max-lines-per-function -- one capture routine kept together */
/** Microphone capture for the server speech-to-text path (Amazon Transcribe behind /v1/voice/transcribe). */

const TARGET_RATE = 16000;
const MAX_MS = 12000;
const NO_SPEECH_MS = 7000;
const SILENCE_MS = 1300;
const SPEECH_RMS = 0.015;

function toPcm16(chunks: Float32Array[], inputRate: number): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  const ratio = inputRate / TARGET_RATE;
  const length = Math.floor(merged.length / ratio);
  const out = new Int16Array(length);
  for (let index = 0; index < length; index += 1) {
    const sample = Math.max(-1, Math.min(1, merged[Math.floor(index * ratio)] ?? 0));
    out[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return new Uint8Array(out.buffer);
}

export function listenViaServer(
  baseUrl: string,
  language: string,
  onText: (text: string) => void,
  onError: (message: string) => void,
  onPartial?: (text: string) => void,
): () => void {
  let cancelled = false;
  let stopCapture: (() => void) | null = null;

  const run = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const sink = context.createGain();
    sink.gain.value = 0;
    const chunks: Float32Array[] = [];
    const started = Date.now();
    let heardSpeech = false;
    let lastVoice = Date.now();
    onPartial?.("Listening…");

    const finish = async (send: boolean) => {
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      const rate = context.sampleRate;
      await context.close();
      if (cancelled || !send) return;
      if (!heardSpeech) {
        onError("I didn't hear anything. Tap the mic and try again.");
        return;
      }
      onPartial?.("Understanding…");
      const pcm = toPcm16(chunks, rate);
      const response = await fetch(`${baseUrl}/v1/voice/transcribe?lang=${encodeURIComponent(language)}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: pcm as unknown as BodyInit,
      });
      if (response.status === 429) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        onError(body?.error?.message ?? "Too many voice requests. Please wait a minute and try again.");
        return;
      }
      if (!response.ok) throw new Error(`transcribe ${response.status}`);
      const { text } = (await response.json()) as { text: string };
      if (cancelled) return;
      if (text.trim()) onText(text.trim());
      else onError("I didn't catch that. Tap the mic and try again.");
    };

    let done = false;
    const stop = (send: boolean) => {
      if (done) return;
      done = true;
      finish(send).catch(() => onError("Voice input failed. Check the connection and try again."));
    };
    stopCapture = () => stop(false);

    processor.onaudioprocess = (event) => {
      if (done) return;
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      chunks.push(data);
      let sum = 0;
      for (const value of data) sum += value * value;
      const now = Date.now();
      if (Math.sqrt(sum / data.length) > SPEECH_RMS) {
        heardSpeech = true;
        lastVoice = now;
      }
      const silentFor = now - lastVoice;
      if (heardSpeech && silentFor > SILENCE_MS) stop(true);
      else if (!heardSpeech && now - started > NO_SPEECH_MS) stop(true);
      else if (now - started > MAX_MS) stop(true);
    };
    source.connect(processor);
    processor.connect(sink);
    sink.connect(context.destination);
  };

  run().catch((error: unknown) => {
    const name = error instanceof DOMException ? error.name : "";
    onError(
      name === "NotAllowedError"
        ? "Microphone permission was denied."
        : "Could not start the microphone.",
    );
  });

  return () => {
    cancelled = true;
    stopCapture?.();
  };
}

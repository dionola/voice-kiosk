import { afterEach, describe, expect, it, vi } from "vitest";

import { listenViaServer } from "../../../packages/voice/src/serverStt";

/** Fake microphone: getUserMedia + AudioContext + ScriptProcessor, driven by the test. */
function installAudio() {
  const track = { stop: vi.fn() };
  const processor: { onaudioprocess: ((e: unknown) => void) | null; connect: () => void; disconnect: () => void } = {
    onaudioprocess: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const context = {
    sampleRate: 48000,
    destination: {},
    createMediaStreamSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
    createScriptProcessor: () => processor,
    createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
    close: vi.fn(async () => undefined),
  };
  vi.stubGlobal(
    "AudioContext",
    vi.fn(function FakeAudioContext() {
      return context;
    }),
  );
  const getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  const frame = (level: number) =>
    processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(level) } });
  return { track, processor, frame, getUserMedia, context };
}

async function flush() {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
}

describe("listenViaServer (microphone -> /v1/voice/transcribe)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("captures speech, stops after silence and posts 16 kHz PCM with the language", async () => {
    vi.useFakeTimers();
    const audio = installAudio();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: " dalawang yumburger " })));
    vi.stubGlobal("fetch", fetchMock);
    const onText = vi.fn();
    const onError = vi.fn();
    const onPartial = vi.fn();
    listenViaServer("https://api.test", "tl-PH", onText, onError, onPartial);
    await flush();
    expect(onPartial).toHaveBeenCalledWith("Listening…");
    audio.frame(0.2); // loud frame: speech heard
    vi.advanceTimersByTime(1500);
    audio.frame(0); // silence longer than 1.3 s ends the utterance
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/voice/transcribe?lang=tl-PH");
    // 4096*2 frames at 48 kHz -> 16 kHz is one third as many 16-bit samples
    expect((init.body as Uint8Array).byteLength).toBe(Math.floor((4096 * 2) / 3) * 2);
    expect(onText).toHaveBeenCalledWith("dalawang yumburger");
    expect(onError).not.toHaveBeenCalled();
    expect(audio.track.stop).toHaveBeenCalled();
  });

  it("reports silence without calling the server", async () => {
    vi.useFakeTimers();
    const audio = installAudio();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const onError = vi.fn();
    listenViaServer("https://api.test", "tl-PH", vi.fn(), onError);
    await flush();
    vi.advanceTimersByTime(7500);
    audio.frame(0);
    await flush();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("didn't hear anything"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a denied microphone and a rate limit to readable messages", async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: vi.fn(async () => Promise.reject(new DOMException("no", "NotAllowedError"))) },
      configurable: true,
    });
    const denied = vi.fn();
    listenViaServer("", "tl-PH", vi.fn(), denied);
    await flush();
    expect(denied).toHaveBeenCalledWith("Microphone permission was denied.");

    const audio = installAudio();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { message: "Slow down" } }), { status: 429 })),
    );
    const limited = vi.fn();
    listenViaServer("", "en-US", vi.fn(), limited);
    await flush();
    audio.frame(0.3);
    vi.advanceTimersByTime(1500);
    audio.frame(0);
    await flush();
    expect(limited).toHaveBeenCalledWith("Slow down");
  });

  it("asks the user to retry when the transcript is empty, and cancel suppresses results", async () => {
    vi.useFakeTimers();
    const audio = installAudio();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ text: "  " }))));
    const onError = vi.fn();
    const onText = vi.fn();
    listenViaServer("", "tl-PH", onText, onError);
    await flush();
    audio.frame(0.3);
    vi.advanceTimersByTime(1500);
    audio.frame(0);
    await flush();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("didn't catch that"));

    const second = installAudio();
    const cancel = listenViaServer("", "tl-PH", onText, vi.fn());
    await flush();
    cancel();
    await flush();
    expect(second.track.stop).toHaveBeenCalled();
    expect(onText).not.toHaveBeenCalled();
  });
});

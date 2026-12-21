import { listenViaServer } from "./serverStt";

export interface VoiceApi {
  supported: boolean;
  listen(
    onText: (text: string) => void,
    onError: (message: string) => void,
    onPartial?: (text: string) => void,
  ): () => void;
  speak(text: string): void;
  cancel(): void;
}

interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

interface SpeechWindow {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
  speechSynthesis?: SpeechSynthesis;
}

/**
 * Local voice adapter: browser SpeechRecognition for Taglish STT and
 * speechSynthesis for replies. Production replaces this with Transcribe + Polly
 * behind the same VoiceApi shape.
 */
export function createVoiceApi(language = "fil-PH"): VoiceApi | undefined {
  if (typeof window === "undefined") return undefined;
  const extended = window as unknown as SpeechWindow;
  const RecognitionClass = extended.SpeechRecognition ?? extended.webkitSpeechRecognition;
  const synth = extended.speechSynthesis;
  const serverBase = process.env.NEXT_PUBLIC_VOICE_STT === "server" ? (process.env.NEXT_PUBLIC_API_BASE_URL ?? "") : null;
  const canCapture = serverBase !== null && Boolean(navigator.mediaDevices?.getUserMedia);
  if (!RecognitionClass && !synth && !canCapture) return undefined;

  return {
    supported: canCapture || Boolean(RecognitionClass),
    listen(onText, onError, onPartial) {
      if (canCapture && serverBase !== null) {
        // Amazon Transcribe path: works in any browser with a microphone, Taglish included.
        return listenViaServer(serverBase, language === "fil-PH" ? "tl-PH" : language, onText, onError, onPartial);
      }
      if (!RecognitionClass) {
        onError("Speech recognition is not available in this browser");
        return () => undefined;
      }
      const recognition = new RecognitionClass();
      recognition.lang = language;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let finalText = "";
        let partialText = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (result.isFinal) finalText += result[0].transcript;
          else partialText += result[0].transcript;
        }
        if (partialText.trim().length > 0) onPartial?.(partialText.trim());
        if (finalText.trim().length > 0) onText(finalText.trim());
      };
      recognition.onerror = (event) => {
        if (event.error !== "aborted") onError(`Voice input failed: ${event.error}`);
      };
      try {
        recognition.start();
      } catch {
        onError("Could not start the microphone");
      }
      return () => recognition.abort();
    },
    speak(text) {
      if (!synth) return;
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = language;
      utterance.rate = 1;
      synth.speak(utterance);
    },
    cancel() {
      synth?.cancel();
    },
  };
}

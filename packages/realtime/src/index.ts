export interface RealtimeApi {
  subscribe(handler: () => void): () => void;
}

export function createEventSourceRealtime(url: string): RealtimeApi {
  return {
    subscribe(handler: () => void) {
      const source = new EventSource(url);
      source.onmessage = () => handler();
      return () => source.close();
    },
  };
}

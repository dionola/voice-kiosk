export interface RealtimeApi {
  subscribe(handler: () => void): () => void;
}

/**
 * Server-sent events with a polling safety net. Lambda function URLs buffer responses, so on the AWS
 * deployment the stream never delivers; the timer keeps boards and the kitchen display fresh anyway.
 */
export function createEventSourceRealtime(url: string, pollMs = 3000): RealtimeApi {
  return {
    subscribe(handler: () => void) {
      const source = new EventSource(url);
      source.onmessage = () => handler();
      const timer = setInterval(handler, pollMs);
      return () => {
        source.close();
        clearInterval(timer);
      };
    },
  };
}

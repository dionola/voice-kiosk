import { subscribeOrderEvents } from "@/lib/server/events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const branch = new URL(request.url).searchParams.get("branch");
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        const payload = event as { branchId?: string };
        if (branch && payload.branchId !== branch) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      try {
        const unlisten = await subscribeOrderEvents(send);
        request.signal.addEventListener("abort", () => {
          void unlisten().finally(() => {
            try {
              controller.close();
            } catch {
              // already closed
            }
          });
        });
      } catch (error) {
        controller.error(error);
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

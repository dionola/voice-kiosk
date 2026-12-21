import type { BoardOrder } from "@kiosk/contracts";
import type { BoardApi } from "@kiosk/board";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export const boardApi: BoardApi = {
  async listBoard() {
    const response = await fetch(`${BASE}/v1/board`, { cache: "no-store", credentials: "include" });
    if (!response.ok) throw new Error("Could not load the board");
    return (await response.json()) as BoardOrder[];
  },
};

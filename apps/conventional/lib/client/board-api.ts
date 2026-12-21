import type { BoardOrder } from "@kiosk/contracts";
import type { BoardApi } from "@kiosk/board";

export const boardApi: BoardApi = {
  async listBoard() {
    const response = await fetch("/api/board", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load the board");
    return (await response.json()) as BoardOrder[];
  },
};

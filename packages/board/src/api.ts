import type { BoardOrder } from "@kiosk/contracts";

export interface BoardApi {
  listBoard(): Promise<BoardOrder[]>;
}

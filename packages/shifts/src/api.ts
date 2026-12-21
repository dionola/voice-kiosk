import type { CloseShiftInput, OpenShiftInput, Shift, ShiftSummary } from "@kiosk/contracts";

export interface ShiftsApi {
  getCurrent(): Promise<Shift | null>;
  getCurrentSummary(): Promise<ShiftSummary>;
  open(input: OpenShiftInput): Promise<Shift>;
  close(input: CloseShiftInput): Promise<Shift>;
  getSummary(shiftId: string): Promise<ShiftSummary>;
}

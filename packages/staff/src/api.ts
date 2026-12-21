import type { StaffCreateInput, StaffMember, StaffUpdateInput } from "@kiosk/contracts";

export interface StaffApi {
  list(): Promise<StaffMember[]>;
  create(input: StaffCreateInput): Promise<StaffMember>;
  update(email: string, input: StaffUpdateInput): Promise<StaffMember>;
}

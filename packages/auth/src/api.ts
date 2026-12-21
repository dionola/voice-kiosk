import type { LoginInput, StaffSession } from "@kiosk/contracts";

export interface AuthApi {
  login(input: LoginInput): Promise<StaffSession>;
  logout(): Promise<void>;
  me(): Promise<StaffSession | null>;
}

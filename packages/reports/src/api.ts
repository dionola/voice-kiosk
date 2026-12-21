import type { DailyReport } from "@kiosk/contracts";

export interface ReportsApi {
  getDaily(date?: string): Promise<DailyReport>;
}

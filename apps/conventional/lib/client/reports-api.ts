import type { DailyReport } from "@kiosk/contracts";
import type { ReportsApi } from "@kiosk/reports";

async function parse(response: Response): Promise<DailyReport> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error?.message ?? "Could not load the report");
  return body as DailyReport;
}

export const reportsApi: ReportsApi = {
  async getDaily(date) {
    const query = date ? `?date=${encodeURIComponent(date)}` : "";
    const response = await fetch(`/api/reports/daily${query}`, {
      cache: "no-store",
      headers: { "X-Actor-Role": "manager" },
    });
    return parse(response);
  },
};

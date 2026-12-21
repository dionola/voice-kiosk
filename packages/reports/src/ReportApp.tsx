"use client";

import { useCallback, useEffect, useState } from "react";
import type { DailyReport } from "@kiosk/contracts";
import { Button, formatMoney } from "@kiosk/ui";

import type { ReportsApi } from "./api";
import { toCsv } from "./csv";

function today(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{label}</p>
      <p className="mt-1 text-2xl font-black tabular-nums">{value}</p>
    </div>
  );
}

export function ReportApp({ api }: { api: ReportsApi }) {
  const [date, setDate] = useState(today);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await api.getDaily(date));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load the report");
    } finally {
      setLoading(false);
    }
  }, [api, date]);

  useEffect(() => {
    void load();
  }, [load]);

  const download = () => {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([toCsv(report)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `sales-${report.businessDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-4 p-4 lg:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-neutral-200">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-red">Manager</p>
          <h1 className="text-3xl font-black tracking-tight">Daily sales report</h1>
          <p className="text-sm text-neutral-500">
            Z-readiness summary for one business day · amounts in PHP
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/admin"
            className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100"
          >
            Menu
          </a>
          <input
            type="date"
            aria-label="Business date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="min-h-11 rounded-xl border border-neutral-300 px-3 text-sm font-semibold"
          />
          <Button variant="secondary" onClick={() => void load()} disabled={loading}>
            {loading ? "Loading…" : "Refresh"}
          </Button>
          <Button onClick={download} disabled={!report}>
            Export CSV
          </Button>
        </div>
      </header>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-red-800">
          {error}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Orders" value={String(report.orderCount)} />
            <Stat label="Gross sales" value={formatMoney(report.grossSales)} />
            <Stat label="Discounts" value={formatMoney(report.discounts)} />
            <Stat label="VAT" value={formatMoney(report.vat)} />
            <Stat label="Net total" value={formatMoney(report.total)} />
            <Stat label="Refunds" value={formatMoney(report.refunds)} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="overflow-hidden rounded-3xl border border-neutral-200 bg-white">
              <h2 className="border-b border-neutral-100 px-4 py-3 text-sm font-bold uppercase tracking-wide text-neutral-500">
                Payments
              </h2>
              <table className="w-full text-left text-sm">
                <tbody>
                  {report.payments.map((payment) => (
                    <tr key={payment.method} className="border-t border-neutral-100">
                      <td className="px-4 py-3 font-semibold capitalize">{payment.method}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatMoney(payment.amount)}
                      </td>
                    </tr>
                  ))}
                  {report.payments.length === 0 && (
                    <tr>
                      <td className="px-4 py-6 text-center text-neutral-500" colSpan={2}>
                        No payments recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>

            <section className="overflow-hidden rounded-3xl border border-neutral-200 bg-white">
              <h2 className="border-b border-neutral-100 px-4 py-3 text-sm font-bold uppercase tracking-wide text-neutral-500">
                Items sold
              </h2>
              <table className="w-full text-left text-sm">
                <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
                  <tr>
                    <th className="px-4 py-2">Item</th>
                    <th className="px-4 py-2 text-right">Qty</th>
                    <th className="px-4 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {report.items.map((item) => (
                    <tr key={item.itemId} className="border-t border-neutral-100">
                      <td className="px-4 py-3 font-semibold">{item.name}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{item.quantity}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatMoney(item.total)}
                      </td>
                    </tr>
                  ))}
                  {report.items.length === 0 && (
                    <tr>
                      <td className="px-4 py-6 text-center text-neutral-500" colSpan={3}>
                        Nothing sold on {report.businessDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>
          </div>

          {report.cancelledCount > 0 && (
            <p className="text-sm text-neutral-500">
              {report.cancelledCount} cancelled order{report.cancelledCount === 1 ? "" : "s"} excluded
              from sales.
            </p>
          )}
        </>
      )}
    </main>
  );
}

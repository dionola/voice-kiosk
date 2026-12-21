"use client";

import type { OrderView } from "@kiosk/contracts";
import { PrintButton, Receipt } from "@kiosk/receipt";

export function ReceiptModal({ order, onClose }: { order: OrderView; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[94vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white shadow-2xl">
        <div className="no-print flex items-center justify-between p-4">
          <h2 className="text-xl font-black">Receipt</h2>
          <button type="button" onClick={onClose} aria-label="Close receipt" className="text-2xl text-neutral-400">
            ×
          </button>
        </div>
        <Receipt order={order} />
        <div className="no-print flex gap-2 p-4">
          <PrintButton label="Print receipt" />
        </div>
      </div>
    </div>
  );
}

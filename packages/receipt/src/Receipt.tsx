import type { OrderView } from "@kiosk/contracts";
import { DEMO_BUSINESS } from "@kiosk/contracts";
import { formatMoney } from "@kiosk/ui";

export function Receipt({
  order,
  business = DEMO_BUSINESS,
}: {
  order: OrderView;
  business?: { name: string; tin: string; address: string };
}) {
  const change = order.payments.reduce((sum, payment) => sum + payment.change, 0);
  const receiptNumber = `OR-${order.businessDate.replaceAll("-", "")}-${order.orderNumberDisplay}`;
  return (
    <div className="receipt-print mx-auto w-full max-w-[420px] bg-white p-4 font-mono text-[12px] leading-snug text-black">
      <header className="text-center">
        <h2 className="text-base font-black uppercase">{business.name}</h2>
        <p>{business.address}</p>
        <p>TIN {business.tin}</p>
        <p className="mt-1 font-bold">{receiptNumber}</p>
        <p>{new Date(order.createdAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })}</p>
      </header>
      <div className="my-2 border-t border-dashed border-black" />
      <p className="text-center font-bold">ORDER #{order.orderNumberDisplay}</p>
      <p className="text-center">
        {order.orderType === "dine-in" ? "DINE IN" : "TAKE OUT"}
        {order.tableId ? ` · TABLE ${order.tableId}` : ""}
      </p>
      <div className="my-2 border-t border-dashed border-black" />
      <ul className="space-y-1">
        {order.pricing.lines.map((line) => (
          <li key={line.lineId}>
            <div className="flex justify-between gap-2">
              <span>
                {line.quantity}× {line.name}
              </span>
              <span>{formatMoney(line.lineTotal)}</span>
            </div>
            {line.optionNames.length > 0 && <p className="pl-4 text-[11px]">{line.optionNames.join(", ")}</p>}
            {line.notes && <p className="pl-4 text-[11px] italic">{line.notes}</p>}
          </li>
        ))}
      </ul>
      <div className="my-2 border-t border-dashed border-black" />
      <Row label="Subtotal" value={formatMoney(order.pricing.subtotal)} />
      <Row label="VATable sale" value={formatMoney(order.pricing.vatableSale)} />
      <Row label="VAT-exempt sale" value={formatMoney(order.pricing.vatExemptSale)} />
      <Row label="VAT (12%)" value={formatMoney(order.pricing.vatAmount)} />
      {order.pricing.discount > 0 && (
        <Row label="Senior/PWD discount" value={`−${formatMoney(order.pricing.discount)}`} />
      )}
      <div className="my-2 border-t border-dashed border-black" />
      <div className="flex justify-between text-sm font-black">
        <span>TOTAL</span>
        <span>{formatMoney(order.pricing.total)}</span>
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      {order.payments.map((payment) => (
        <Row
          key={payment.id}
          label={`${payment.method.toUpperCase()}${payment.reference ? ` ${payment.reference}` : ""}`}
          value={formatMoney(payment.amount)}
        />
      ))}
      {change > 0 && <Row label="Change" value={formatMoney(change)} />}
      {order.discount && (
        <>
          <div className="my-2 border-t border-dashed border-black" />
          <p className="text-[11px]">
            {order.discount.type.toUpperCase()} ID: {order.discount.idNumber} · {order.discount.name}
          </p>
        </>
      )}
      <div className="my-2 border-t border-dashed border-black" />
      <p className="text-center text-[11px] uppercase">Payment: {order.paymentStatus}</p>
      <p className="text-center text-[11px]">Thank you! This is a demo receipt.</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

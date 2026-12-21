"use client";

import { Button } from "@kiosk/ui";

export function PrintButton({ label = "Print receipt" }: { label?: string }) {
  return (
    <Button className="no-print" onClick={() => window.print()} size="lg">
      {label}
    </Button>
  );
}

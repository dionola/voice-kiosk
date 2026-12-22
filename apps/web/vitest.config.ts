import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": root,
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      allowExternal: true,
      reporter: ["text", "lcov"],
      include: [
        `${path.resolve(root, "../../packages/ui/src")}/**/*.{ts,tsx}`,
        // core logic of the feature packages: cart view, order confirmation, order card, queue, board polling
        ...[
          "kiosk/src/CartPanel.tsx",
          "kiosk/src/OrderConfirmation.tsx",
          "pos/src/OrderCard.tsx",
          "pos/src/queue.ts",
          "pos/src/errors.ts",
          "board/src/BoardApp.tsx",
          "kiosk/src/MenuGrid.tsx",
          "kiosk/src/ItemCustomizer.tsx",
          "kiosk/src/KioskVoiceOverlay.tsx",
          "voice/src/serverStt.ts",
          "pos/src/QrPaymentModal.tsx",
          "admin/src/AdminApp.tsx",
          "reports/src/ReportApp.tsx",
          "reports/src/csv.ts",
          "agent/src/AgentChat.tsx",
          "audit/src/AuditApp.tsx",
          "auth/src/LoginApp.tsx",
          "pos/src/DiscountModal.tsx",
          "pos/src/KdsApp.tsx",
          "pos/src/PosApp.tsx",
          "receipt/src/Receipt.tsx",
          "shifts/src/ShiftsApp.tsx",
          "staff/src/StaffApp.tsx",
          "status/src/OrderStatusApp.tsx",
        ].map((file) => path.resolve(root, "../../packages", file)),
      ],
      exclude: ["**/*.d.ts"],
      thresholds: {
        lines: 90,
        statements: 90,
        functions: 90,
        branches: 85,
      },
    },
  },
});

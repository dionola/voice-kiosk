import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: root,
  serverExternalPackages: ["@electric-sql/pglite"],
  transpilePackages: ["@kiosk/ui", "@kiosk/contracts", "@kiosk/kiosk", "@kiosk/pos", "@kiosk/board", "@kiosk/admin", "@kiosk/status", "@kiosk/receipt", "@kiosk/realtime", "@kiosk/reports", "@kiosk/agent", "@kiosk/voice", "@kiosk/shifts", "@kiosk/auth", "@kiosk/audit", "@kiosk/staff"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;

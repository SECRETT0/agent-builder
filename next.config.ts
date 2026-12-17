import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native module and child-process code must stay on the Node side, unbundled.
  serverExternalPackages: ["better-sqlite3", "@modelcontextprotocol/sdk"],
};

export default nextConfig;

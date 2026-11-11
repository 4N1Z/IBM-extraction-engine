import type { NextConfig } from "next";

const API = process.env.ENGINE_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  devIndicators: false,
  // the password middleware buffers request bodies; let 40 MB uploads through (engine limit)
  experimental: { middlewareClientMaxBodySize: "40mb" },
  // the browser talks to /api; Next forwards to the Express engine
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/:path*` }];
  },
};

export default nextConfig;

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Mode dev: hindari double-mount effect yang menggandakan request API.
  reactStrictMode: false,
  // Menyembunyikan badge/indicator Dev Tools Next.js di mode development
  devIndicators: false,
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;

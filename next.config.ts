import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  turbopack: { root: __dirname },
  serverExternalPackages: ["@electric-sql/pglite", "pg", "pino", "@node-rs/argon2", "twilio", "nodemailer"],
  images: { formats: ["image/avif", "image/webp"] },
  experimental: { optimizePackageImports: ["lucide-react", "recharts", "motion"] },
  typescript: { ignoreBuildErrors: false },
};

export default nextConfig;

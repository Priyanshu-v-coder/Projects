import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  outputFileTracingRoot: __dirname,
  serverExternalPackages: ["@node-rs/argon2", "pg", "sanitize-html", "@electric-sql/pglite"],
  images: {
    unoptimized: true,
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.alias = {
        ...(config.resolve.alias || {}),
        process: path.join(
          __dirname,
          "node_modules/next/dist/compiled/process/browser.js"
        ),
        buffer: false,
      };
      config.resolve.fallback = {
        ...(config.resolve.fallback || {}),
        buffer: false,
      };
    }
    return config;
  },
};

export default nextConfig;

import withPWA from "@ducanh2912/next-pwa";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // recharts v3 and its deps ship ESM-only modules that webpack can't handle
  // without explicit transpilation
  transpilePackages: ["recharts", "victory-vendor"],

  // pino uses worker_threads for transports — must not be bundled by webpack
  experimental: {
    serverComponentsExternalPackages: ["pino", "pino-pretty"],
  },
  webpack(config, { dev }) {
    if (dev) {
      config.cache = false;
    }
    return config;
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.r2.cloudflarestorage.com",
      },
      {
        protocol: "https",
        hostname: "pub-8b013d06768841f7a14bf65b8219e6f6.r2.dev",
      },
    ],
  },
  output: "standalone",

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
      {
        source: "/api/super/templates/:slug/pdf",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

const withPWAConfig = withPWA({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  cacheOnFrontEndNav: false,
  aggressiveFrontEndNavCaching: false,
  reloadOnOnline: false,
  customWorkerSrc: "worker",
  workboxOptions: {
    runtimeCaching: [
      {
        // Never cache authenticated APIs, admin panels, or dynamic document pages
        urlPattern: ({ url }) =>
          url.pathname.startsWith("/api/") ||
          url.pathname.startsWith("/admin") ||
          url.pathname.startsWith("/super-admin") ||
          url.pathname.startsWith("/ver/"),
        handler: "NetworkOnly",
      },
      {
        // Static assets (images, fonts, JS/CSS chunks)
        urlPattern: ({ request }) =>
          request.destination === "style" ||
          request.destination === "script" ||
          request.destination === "font" ||
          request.destination === "image",
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "static-assets",
          expiration: { maxEntries: 64, maxAgeSeconds: 7 * 24 * 60 * 60 },
        },
      },
    ],
  },
});

export default withPWAConfig(nextConfig);

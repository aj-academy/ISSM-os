import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // CSP deferred: Next.js + Supabase Auth need a measured allowlist before enablement.
];

const deploymentSurface =
  process.env.VERCEL_ENV ||
  (process.env.VERCEL === "1" ? "preview" : "local");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  // Inline non-secret deployment surface + expected project ref for client isolation checks.
  // Values are project refs / env names only — never tokens.
  env: {
    ISSM_DEPLOYMENT_SURFACE: deploymentSurface,
    ISSM_EXPECTED_SUPABASE_REF_BUILD: process.env.ISSM_EXPECTED_SUPABASE_REF || "",
  },
  experimental: {
    // Public admissions forms accept FILE_UPLOAD answers (<= 5 MB each, <= 10 MB total).
    serverActions: { bodySizeLimit: "12mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      // Favicon / PWA icons are linked from every document; long cache cuts repeat hits in Network.
      {
        source: "/icons/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/super-admin", destination: "/super-admin/dashboard", permanent: false },
      { source: "/super-admin/settings", destination: "/super-admin/dashboard", permanent: false },
      {
        source: "/super-admin/module-access",
        destination: "/super-admin/users?category=all",
        permanent: false,
      },
      {
        source: "/super-admin/admins",
        destination: "/super-admin/users?category=module-admins",
        permanent: false,
      },
      {
        source: "/super-admin/campuses",
        destination: "/super-admin/organization",
        permanent: false,
      },
      { source: "/academics/super-admin", destination: "/academics/admin", permanent: false },
      { source: "/academics/super-admin/:path*", destination: "/academics/admin/:path*", permanent: false },
      { source: "/academics-admin", destination: "/academics/admin", permanent: false },
      { source: "/academics-admin/:path*", destination: "/academics/admin/:path*", permanent: false },
      { source: "/academics/admin/placement/companies", destination: "/placements/companies", permanent: false },
      { source: "/academics/admin/placement/companies/:path*", destination: "/placements/companies/:path*", permanent: false },
      { source: "/academics/admin/placement/drives", destination: "/placements/drives", permanent: false },
      { source: "/academics/admin/placement/drives/:path*", destination: "/placements/drives/:path*", permanent: false },
      { source: "/coordinator", destination: "/academics/coordinator", permanent: false },
      { source: "/coordinator/:path*", destination: "/academics/coordinator/:path*", permanent: false },
      { source: "/faculty", destination: "/academics/faculty", permanent: false },
      { source: "/faculty/:path*", destination: "/academics/faculty/:path*", permanent: false },
      { source: "/student", destination: "/academics/student", permanent: false },
      { source: "/student/:path*", destination: "/academics/student/:path*", permanent: false },
    ];
  },
  async rewrites() {
    return [
      { source: "/academics/coordinator", destination: "/coordinator" },
      { source: "/academics/coordinator/:path*", destination: "/coordinator/:path*" },
      { source: "/academics/faculty", destination: "/faculty" },
      { source: "/academics/faculty/:path*", destination: "/faculty/:path*" },
      { source: "/academics/student", destination: "/student" },
      { source: "/academics/student/:path*", destination: "/student/:path*" },
    ];
  },
  turbopack: {},
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve = config.resolve || {};
      config.resolve.fallback = {
        ...config.resolve.fallback,
        crypto: false,
        fs: false,
        path: false,
        stream: false,
        buffer: false,
      };
    }
    return config;
  },
};

export default nextConfig;

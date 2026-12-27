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

const isolatedDistDir = String(process.env.ISSM_NEXT_DIST_DIR || "").trim();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  // Isolated runtimes:
  // - Owner acceptance :3016 -> ISSM_NEXT_DIST_DIR=.next-owner + `next start` (no HMR)
  // - QA dev :3018 -> ISSM_NEXT_DIST_DIR=.next-qa + `next dev`
  ...(isolatedDistDir ? { distDir: isolatedDistDir } : {}),
  // Inline non-secret deployment surface + expected project ref for client isolation checks.
  // Values are project refs / env names only — never tokens.
  env: {
    ISSM_DEPLOYMENT_SURFACE: deploymentSurface,
    ISSM_EXPECTED_SUPABASE_REF_BUILD: process.env.ISSM_EXPECTED_SUPABASE_REF || "",
  },
  experimental: {
    // Public forms need 12 MB; admissions lead imports accept a bounded 25 MB file
    // plus multipart metadata so a 20,000-row workbook can reach validation.
    serverActions: { bodySizeLimit: "26mb" },
    // Reuse a page you just left so moving between Admissions screens is instant.
    staleTimes: { dynamic: 30, static: 300 },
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
      // Obsolete Classes workspace → Timetable (before generic /faculty/:path* rewrite target).
      {
        source: "/academics/faculty/classes",
        destination: "/academics/faculty/timetable",
        permanent: false,
      },
      {
        source: "/academics/faculty/classes/:path*",
        destination: "/academics/faculty/timetable",
        permanent: false,
      },
      { source: "/faculty/:path*", destination: "/academics/faculty/:path*", permanent: false },
      { source: "/student/login", destination: "/academics/login", permanent: false },
      { source: "/academics/student/login", destination: "/academics/login", permanent: false },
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

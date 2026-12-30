import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
        pathname: "/images/u1y6t81y/**",
      },
    ],
  },
  // The applicant portal's local database. A dev dependency that is loaded only
  // when PORTAL_DB=pglite, so it stays out of the bundle and the deployment.
  serverExternalPackages: ["@electric-sql/pglite"],
  outputFileTracingExcludes: {
    "/*": ["./node_modules/@electric-sql/**", "./.portal-dev/**"],
  },
};

export default withBundleAnalyzer(nextConfig);

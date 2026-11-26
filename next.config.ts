import type { NextConfig } from "next";

const config: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "sharp"],
  outputFileTracingIncludes: { "/api/**/*": ["./supabase/migrations/*.sql"] },
  outputFileTracingExcludes: { "/*": ["./.rehearsal/**/*"] },
};

export default config;

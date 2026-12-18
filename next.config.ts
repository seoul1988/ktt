import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "10.0.0.74",
    "10.0.0.74:3000",
  ],

  images: {
    remotePatterns: [
      { protocol: "https", hostname: "zultqdhzynoftvaglant.supabase.co", pathname: "/storage/v1/object/public/**" },
    ],
    formats: ["image/webp"],
    minimumCacheTTL: 86400,
  },

  experimental: {
    webpackBuildWorker: true,

    // 빌드 시 동시에 처리하는 페이지 수를 줄여
    // 메모리 사용량을 낮춤
    staticGenerationMaxConcurrency: 1,

    // worker 하나가 한 번에 처리하는 페이지 수
    staticGenerationMinPagesPerWorker: 1,
  },

  async rewrites() {
    return [
      {
        source: "/.well-known/apple-developer-merchantid-domain-association",
        destination: "/api/apple-pay-domain-association",
      },
    ];
  },
};

export default nextConfig;


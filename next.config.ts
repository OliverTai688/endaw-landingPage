import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 打包時記下「這一版是在 Vercel 上打包的」，執行時才知道可以信 Vercel 填的來源位址
  env: { BUILT_ON_VERCEL: process.env.VERCEL ?? '' },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },
};

export default nextConfig;

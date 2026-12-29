import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 关闭开发模式左下角的 Next 指示器浮窗（仅 dev 存在，生产构建本就没有）
  devIndicators: false,
  // 8 源串行抓取需 20~60 秒，rewrites 代理默认 30 秒超时会掐断长请求返回 500
  experimental: {
    proxyTimeout: 120_000,
  },
  // 浏览器端同源请求 /api/*，由 Next 代理到 API 服务，cookie 不跨域
  async rewrites() {
    return [{ source: '/api/:path*', destination: 'http://127.0.0.1:3001/api/:path*' }];
  },
};

export default nextConfig;

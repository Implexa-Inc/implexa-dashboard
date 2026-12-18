/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    // Protect the initial document, redirects and requests before metadata renders.
    return [{ source: '/agent-proposals/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] }];
  },
  experimental: { serverActions: { bodySizeLimit: '2mb' } },
};
module.exports = nextConfig;

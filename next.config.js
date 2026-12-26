/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    // Protect the initial document, redirects and requests before metadata renders.
    const headers = [
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Content-Security-Policy', value: "base-uri 'self'; frame-ancestors 'self'; object-src 'none'" },
    ];
    const sensitive = [
      '/agent-proposals/:path*', '/review/:path*', '/login', '/signup', '/auth/:path*', '/cli-auth', '/get-app',
      '/forgot-password', '/reset-password', '/install', '/onboarding/:path*',
    ];
    // Keep the default and exceptions in the same routing layer. Vercel's
    // global response headers would otherwise replace the stricter value.
    return [
      { source: '/:path*', headers: [{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }] },
      ...sensitive.map(source => ({ source, headers })),
      { source:'/approve', headers:[...headers.filter(h=>h.key!=='Content-Security-Policy'),
        { key:'Content-Security-Policy',value:"base-uri 'none'; frame-ancestors 'none'; object-src 'none'" },
        { key:'Cache-Control',value:'private, no-store' }] },
    ];
  },
  experimental: { serverActions: { bodySizeLimit: '2mb' } },
};
module.exports = nextConfig;

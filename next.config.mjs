const config = {
  agentRules: false,
  experimental: {agentUpgrade: false},
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: ['sharp'],
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        {key: 'X-Content-Type-Options', value: 'nosniff'},
        {key: 'Referrer-Policy', value: 'same-origin'},
        {key: 'X-Frame-Options', value: 'DENY'},
        {key: 'X-Robots-Tag', value: 'noindex, nofollow'},
      ],
    }]
  },
}

export default config

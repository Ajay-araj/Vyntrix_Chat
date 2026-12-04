const configuredOrigin = process.env.RENDER_API_ORIGIN?.trim()

if (!configuredOrigin || !URL.canParse(configuredOrigin)) {
  throw new Error('Set RENDER_API_ORIGIN to the Render API HTTPS origin in Vercel.')
}

const api = new URL(configuredOrigin)
if (api.protocol !== 'https:' || api.username || api.password || api.pathname !== '/' || api.search || api.hash) {
  throw new Error('RENDER_API_ORIGIN must be an HTTPS origin without a path, query, fragment, or credentials.')
}

if (process.env.VITE_API_BASE_URL?.trim()) {
  throw new Error('Leave VITE_API_BASE_URL unset on Vercel so API requests use the same-origin rewrite.')
}

export const config = {
  framework: 'vite',
  installCommand: 'npm ci',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [
    { source: '/api/:path*', destination: `${api.origin}/api/:path*` },
    { source: '/((?!api(?:/|$)|assets(?:/|$)|\\.well-known(?:/|$)).*)', destination: '/index.html' },
  ],
}

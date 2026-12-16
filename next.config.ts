import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  compress: true,
  poweredByHeader: false,
  serverExternalPackages: [
    'pg',
    'firebase-admin',
    'bcryptjs',
    'ws',
    'stripe',
    'nodemailer',
    'livekit-server-sdk',
    '@google/genai',
    'drizzle-orm',
  ],
  outputFileTracingExcludes: {
    '*': [
      'node_modules/firebase-tools/**',
      'node_modules/typescript/**',
      'node_modules/@esbuild/**',
      'node_modules/monaco-editor/**',
      'node_modules/pglite-2/**',
    ],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'motion', 'motion/react', '@tanstack/react-query', 'yjs', 'livekit-client'],
    webpackMemoryOptimizations: true,
  },
  onDemandEntries: {
    maxInactiveAge: 25 * 1000,
    pagesBufferLength: 2,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  productionBrowserSourceMaps: false,
  // Allow access to remote image placeholder.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**', // This allows any path under the hostname
      },
    ],
  },
  webpack: (config, {dev}) => {
    config.devtool = false;
    if (!dev) {
      config.cache = false;
    }
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;

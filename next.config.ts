import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  webpack: (config) => {
    config.resolve = config.resolve ?? {};
    config.resolve.fallback = {
      ...(config.resolve.fallback ?? {}),
      fs: false,
      net: false,
      tls: false,
    };

    const optionalExternals = ['pino-pretty', 'lokijs', 'encoding'];
    if (Array.isArray(config.externals)) {
      config.externals.push(...optionalExternals);
    } else if (config.externals) {
      config.externals = [config.externals, ...optionalExternals];
    } else {
      config.externals = optionalExternals;
    }

    config.ignoreWarnings = [
      ...(config.ignoreWarnings ?? []),
      { module: /pino-pretty|lokijs|encoding/ },
    ];

    return config;
  },
};

export default nextConfig;

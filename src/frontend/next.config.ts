import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    const apiUrl = process.env.API_URL ?? "http://localhost:3001";
    return [
      {
        source: "/seguridad/:path*",
        destination: `${apiUrl}/seguridad/:path*`,
      },
      {
        source: "/auth/:path*",
        destination: `${apiUrl}/auth/:path*`,
      },
      {
        source: "/agenda/:path*",
        destination: `${apiUrl}/agenda/:path*`,
      },
      {
        source: "/laboratorio/:path*",
        destination: `${apiUrl}/laboratorio/:path*`,
      },
      {
        source: "/facturacion/:path*",
        destination: `${apiUrl}/facturacion/:path*`,
      },
      {
        source: "/historia/:path*",
        destination: `${apiUrl}/historia/:path*`,
      },
      {
        source: "/reportes-api/:path*",
        destination: `${apiUrl}/reportes/:path*`,
      },
      {
        source: "/usuarios/:path*",
        destination: `${apiUrl}/usuarios/:path*`,
      },
      {
        source: "/auditoria/:path*",
        destination: `${apiUrl}/auditoria/:path*`,
      },
      {
        source: "/pacientes-api/:path*",
        destination: `${apiUrl}/pacientes/:path*`,
      },
    ];
  },
};

export default nextConfig;

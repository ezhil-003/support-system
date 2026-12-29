import { defineConfig, loadEnv, type Plugin } from 'vite';
import { devtools } from '@tanstack/devtools-vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import { redact } from '@tanstack/redact/vite';
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';

const envDir = '../..';

/**
 * Fills the placeholders in index.html and preloads the two font files the
 * first screen uses, which the browser would otherwise find only after the CSS.
 */
function documentHead({
  appName,
  siteUrl,
  apiOrigin,
}: {
  appName: string;
  siteUrl: string;
  apiOrigin: string;
}): Plugin {
  return {
    name: 'document-head',
    transformIndexHtml: {
      order: 'post',
      handler: (html, { bundle }) => ({
        html: html
          .replaceAll('%APP_NAME%', appName)
          .replaceAll('%SITE_URL%', siteUrl),
        tags: [
          {
            tag: 'link',
            attrs: { rel: 'preconnect', href: apiOrigin, crossorigin: true },
            injectTo: 'head-prepend',
          },
          ...Object.keys(bundle ?? {})
            .filter((file) =>
              /space-mono-latin-\d+-normal.*\.woff2$/.test(file),
            )
            .map((file) => ({
              tag: 'link',
              attrs: {
                rel: 'preload',
                href: `/${file}`,
                as: 'font',
                type: 'font/woff2',
                crossorigin: true,
              },
              injectTo: 'head-prepend' as const,
            })),
        ],
      }),
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, ['VITE_', 'VERCEL_PROJECT_']);
  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL;
  // Link previews need an absolute image address.
  const siteUrl =
    env.VITE_SITE_URL ?? (vercelHost ? `https://${vercelHost}` : '');

  return {
    envDir,
    resolve: { tsconfigPaths: true },
    plugins: [
      devtools(),
      tailwindcss(),
      tanstackRouter({ target: 'react', autoCodeSplitting: true }),
      viteReact(),
      babel({ presets: [reactCompilerPreset()] }),
      redact(),
      documentHead({
        appName: env.VITE_APP_TITLE || 'PulseHook Support',
        siteUrl: siteUrl.replace(/\/+$/, ''),
        apiOrigin: new URL(env.VITE_API_URL || 'http://localhost:4000').origin,
      }),
    ],
  };
});

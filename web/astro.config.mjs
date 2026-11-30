import { defineConfig } from 'astro/config';

export default defineConfig({
  // Set PUBLIC_SITE_URL once the custom domain is live (used for canonical URLs).
  site: process.env.PUBLIC_SITE_URL || undefined,
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});

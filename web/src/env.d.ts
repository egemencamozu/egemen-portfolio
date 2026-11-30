/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** e.g. https://func-egp-xxxxx.azurewebsites.net/api */
  readonly PUBLIC_API_BASE: string;
  readonly PUBLIC_ENTRA_CLIENT_ID: string;
  readonly PUBLIC_ENTRA_TENANT_ID: string;
  /** GA4 measurement id, G-XXXXXXX. Empty disables analytics. */
  readonly PUBLIC_GA_ID?: string;
  readonly PUBLIC_SITE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  dataLayer: unknown[];
  gtag?: (...args: unknown[]) => void;
}

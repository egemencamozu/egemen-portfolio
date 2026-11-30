// Google Analytics 4. Loaded only when PUBLIC_GA_ID is set.
// Page views are sent manually because navigation happens client-side.
const ID = import.meta.env.PUBLIC_GA_ID;

let ready = false;

export function initAnalytics() {
  if (!ID || ready) return;
  ready = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };
  window.gtag('js', new Date());
  window.gtag('config', ID, { send_page_view: false });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ID)}`;
  document.head.append(s);
}

export function pageView() {
  window.gtag?.('event', 'page_view', { page_location: location.href, page_title: document.title });
}

/**
 * Custom events used on the site:
 *   portrait_interact  first drag of the 3D portrait
 *   project_open       a project page is opened (project_slug)
 *   contact_submit     contact form sent
 *   cv_download        CV link clicked
 *   upload_image       admin uploaded an image or CV (purpose)
 */
export function track(name: string, params: Record<string, string | number> = {}) {
  window.gtag?.('event', name, params);
}

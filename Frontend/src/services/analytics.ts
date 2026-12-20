type Gtag = (command: 'set', parameter: string, value: string) => void;

declare global {
  interface Window {
    /** Google tag command queue defined by the snippet in index.html; undefined when the tag is blocked. */
    gtag?: Gtag;
  }
}

/**
 * The only page URL GA4 may receive: the origin and the path.
 * The query string and the fragment are left out because old share links carried financial data there.
 */
export function measuredPageLocation(path: string = window.location.pathname): string {
  return window.location.origin + path;
}

/**
 * Runs after every route change so that the engagement, scroll and click events of the tag are
 * attributed to the new path. The page view for the change itself reads the address bar; the first
 * script in index.html keeps it free of the query string and the fragment.
 */
export function reportRouteChange(path: string): void {
  window.gtag?.('set', 'page_location', measuredPageLocation(path));
}

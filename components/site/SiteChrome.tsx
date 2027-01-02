"use client";

// The site's shared chrome: sticky proof-pale header with the centered nav and
// a one-row mobile menu, and the ink footer with every public page linked.
// Words come from lib/ui-strings.ts; the page passes its route config as props.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { SiteEvents } from "../SiteEvents";
import { sans, serif } from "../../lib/fonts";
import { uiStringsFor } from "../../lib/ui-strings";
import { isPreviewDeployment, siteConfig } from "../../lib/site-config";

/** The owner's analytics tags, rendered from lib/site-config.json production
 *  only — previews (any NEXT_PUBLIC_BUILD_ENV but "production") stay clean.
 *  Missing ids draw nothing. External hosts are sanctioned in
 *  scripts/csp-script-hosts.mjs; the inline gtag bootstrap is hashed into the
 *  postbuild CSP manifest automatically. */
function AnalyticsTags() {
  if (isPreviewDeployment()) return null;
  const tags = siteConfig.analyticsTags;
  if (!tags) return null;
  const ga4 = typeof tags.ga4 === "string" && tags.ga4 ? tags.ga4 : null;
  const plausible =
    tags.plausible && typeof tags.plausible.src === "string" && tags.plausible.src ? tags.plausible : null;
  return (
    <>
      {ga4 ? (
        <>
          <script async src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`} />
          <script
            dangerouslySetInnerHTML={{
              __html:
                'window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}' +
                `gtag("js",new Date());gtag("config","${ga4}");`,
            }}
          />
        </>
      ) : null}
      {plausible ? <script defer data-domain={plausible.domain} src={plausible.src} /> : null}
    </>
  );
}

export type ChromeConfig = {
  brandLogo: string | null;
  nav: { label: string; href: string }[];
  footerGroups: { title: string; links: { label: string; href: string }[] }[];
  footerNote: string;
};

/** Wraps the whole visible page: skip link, self-hosted font variables, the
 * measurement kit's watcher (mounted once here), then header / page / footer. */
export function SiteFrame({ children }: { children: ReactNode }) {
  const t = uiStringsFor();
  return (
    <div className={`${sans.variable} ${serif.variable} ss-frame`}>
      <a className="ss-skip" href="#main">{t.chrome.skip}</a>
      <SiteEvents />
      <AnalyticsTags />
      {children}
    </div>
  );
}

export function SiteHeader({ config, currentPath }: { config: ChromeConfig; currentPath?: string }) {
  const t = uiStringsFor();
  const pathname = usePathname();
  const path = currentPath ?? pathname ?? "";
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const active = (href: string) => (href === "/" ? path === "/" || path === "" : path.startsWith(href));

  return (
    <header className="ss-header">
      <div className="ss-container ss-header-row">
        <Link href="/" className="ss-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {config.brandLogo ? <img src={config.brandLogo} alt="" width={28} height={28} /> : null}
          <span>{t.chrome.brandName}</span>
        </Link>
        <nav className="ss-nav" aria-label={t.chrome.navLabel}>
          {config.nav.map((item) => (
            <Link key={item.href} href={item.href} aria-current={active(item.href) ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
        </nav>
        <p className="ss-header-tag">{t.chrome.freeTag}</p>
        <button
          type="button"
          className="ss-menu-btn"
          aria-expanded={open}
          aria-controls="ss-mobile-nav"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? t.chrome.closeMenu : t.chrome.menu}
        </button>
      </div>
      {open ? (
        <nav id="ss-mobile-nav" className="ss-mobile-panel" aria-label={t.chrome.navLabel}>
          {config.nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active(item.href) ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}

export function SiteFooter({ config }: { config: ChromeConfig }) {
  const t = uiStringsFor();
  return (
    <footer className="ss-footer">
      <div className="ss-container ss-footer-inner">
        <div className="ss-footer-grid">
          <div className="ss-footer-brand-col">
            <p className="ss-footer-brand-name">{t.chrome.brandName}</p>
            <p className="ss-footer-note">{config.footerNote}</p>
          </div>
          {config.footerGroups.map((group) => (
            <nav key={group.title} className="ss-footer-group" aria-label={group.title}>
              <h2>{group.title}</h2>
              <ul className="ss-footer-list">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="ss-footer-meta">
          <p>{t.chrome.copyright(t.chrome.brandName)}</p>
        </div>
      </div>
    </footer>
  );
}

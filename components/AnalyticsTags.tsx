"use client";

// The site's own analytics loader. Reads the owner's connected tags from
// lib/site-config.json (Shipsite keeps analyticsTags current) and mounts each
// vendor's tag on the production build only — previews never measure. Mounted
// once in the rendered body by components/PageRenderer.tsx; the component
// itself renders nothing.
import { useEffect } from "react";
import { siteConfig, type SiteConfig } from "@/lib/site-config";

type AnalyticsTags = NonNullable<SiteConfig["analyticsTags"]>;

let mounted = false;

/** Append one vendor script to <head>, deduplicated by its exact src. */
function appendScript(src: string, attrs: Record<string, string> = {}) {
  const id = `analytics-tag:${src}`;
  if (document.getElementById(id)) return;
  const script = document.createElement("script");
  script.id = id;
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

export default function AnalyticsTags() {
  useEffect(() => {
    // Only the production build measures (compile-time NEXT_PUBLIC_BUILD_ENV).
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production" || mounted) return;
    mounted = true;
    const tags = siteConfig.analyticsTags as AnalyticsTags | undefined;
    if (!tags) return;
    const w = window as unknown as {
      dataLayer?: unknown[];
      gtag?: ((...args: unknown[]) => void) & { q?: unknown[] };
      clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
    };
    // Google Analytics 4: bootstrap as ordinary code, then the vendor's
    // loader script.
    if (tags.ga4) {
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag(...args: unknown[]) {
        w.dataLayer!.push(args);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      appendScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
    }
    // Google Tag Manager.
    if (tags.gtm) {
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
    }
    // Microsoft Clarity.
    if (tags.clarity) {
      w.clarity =
        w.clarity ||
        function clarity(...args: unknown[]) {
          (w.clarity!.q = w.clarity!.q || []).push(args);
        };
      appendScript(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
    }
    // Cloudflare Web Analytics' beacon.
    if (tags.cloudflare) {
      appendScript("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }
    // Plausible: src read from the config, never written here; only https is
    // mounted, and an invalid address is skipped, never fatal.
    const plausibleSrc = tags.plausible?.src;
    if (plausibleSrc) {
      try {
        if (new URL(plausibleSrc).protocol !== "https:") throw new Error("plausible_src_not_https");
        appendScript(plausibleSrc, { "data-domain": tags.plausible?.domain ?? "" });
      } catch {
        // An unparseable or non-https src contributes no tag.
      }
    }
  }, []);
  return null;
}

"use client";
// The owner's analytics tags (lib/site-config.json analyticsTags), loaded on
// the production build only. The component renders nothing: in a useEffect it
// appends each configured vendor's script to document.head, writing each
// vendor's bootstrap as ordinary code (never script text, so the CSP manifest
// needs no extra inline hash). Preview and dev builds stay clean.
import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

type PlausibleTags = { src?: string; domain?: string };
type AnalyticsTags = {
  ga4?: string;
  gtm?: string;
  clarity?: string;
  cloudflare?: string;
  plausible?: PlausibleTags;
};

function appendScript(src: string, attrs: Record<string, string> = {}) {
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
}

export default function AnalyticsLoader() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = (siteConfig as { analyticsTags?: AnalyticsTags } | null)?.analyticsTags;
    if (!tags || typeof tags !== "object") return;

    // Google Analytics 4 (analyticsTags.ga4).
    if (typeof tags.ga4 === "string" && tags.ga4) {
      const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag(...args: unknown[]) {
        w.dataLayer!.push(args);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      appendScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
    }

    // Google Tag Manager (analyticsTags.gtm).
    if (typeof tags.gtm === "string" && tags.gtm) {
      const w = window as unknown as { dataLayer?: unknown[] };
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
    }

    // Microsoft Clarity (analyticsTags.clarity).
    if (typeof tags.clarity === "string" && tags.clarity) {
      const w = window as unknown as { clarity?: ((...args: unknown[]) => void) & { q?: unknown[] } };
      w.clarity =
        w.clarity ||
        function clarity(...args: unknown[]) {
          (w.clarity!.q = w.clarity!.q || []).push(args);
        };
      appendScript(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
    }

    // Cloudflare Web Analytics (analyticsTags.cloudflare: the beacon token).
    if (typeof tags.cloudflare === "string" && tags.cloudflare) {
      appendScript("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    // Plausible (analyticsTags.plausible.src with its data-domain). The src
    // comes from the config, never written here; a non-https or unparsable
    // address is skipped.
    const plausible = tags.plausible;
    if (plausible && typeof plausible.src === "string" && plausible.src) {
      try {
        if (new URL(plausible.src).protocol === "https:") {
          appendScript(plausible.src, {
            ...(typeof plausible.domain === "string" && plausible.domain ? { "data-domain": plausible.domain } : {}),
          });
        }
      } catch {
        // Invalid URL: skip.
      }
    }
  }, []);

  return null;
}

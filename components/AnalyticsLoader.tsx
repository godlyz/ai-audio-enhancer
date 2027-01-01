"use client";

// The owner's analytics tags (lib/site-config.json, key analyticsTags) load on the
// production build only: this component renders nothing and, from one useEffect,
// appends each configured vendor's script to <head> exactly once. Every URL below
// is a vendor's own bootstrap address or a tag's own configured src — nothing else.
import { useEffect } from "react";
import siteConfig from "../lib/site-config.json";

type AnalyticsTags = {
  ga4?: string;
  gtm?: string;
  clarity?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

const append = (src: string, attrs: Record<string, string> = {}) => {
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.appendChild(script);
};

export default function AnalyticsLoader() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const w = window as any;
    if (w.__shipsiteAnalyticsLoaded) return; // never load a tag twice
    w.__shipsiteAnalyticsLoaded = true;
    const tags = (siteConfig as { analyticsTags?: AnalyticsTags }).analyticsTags;
    if (!tags) return;
    if (tags.ga4) {
      w.dataLayer = w.dataLayer || [];
      w.gtag = function () {
        w.dataLayer.push(arguments);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      append(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
    }
    if (tags.gtm) {
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      append(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
    }
    if (tags.clarity) {
      w.clarity =
        w.clarity ||
        function (...args: unknown[]) {
          (w.clarity.q = w.clarity.q || []).push(args);
        };
      append(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
    }
    if (tags.cloudflare) {
      append("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }
    const plausible = tags.plausible;
    if (plausible) {
      // The src comes from the config, never written here; an address that is not
      // https is skipped, not repaired.
      try {
        const src = typeof plausible === "string" ? "https://plausible.io/js/script.js" : String(plausible.src ?? "");
        if (src && new URL(src).protocol === "https:") {
          const domain = typeof plausible === "string" ? plausible : String(plausible.domain ?? new URL(src).hostname);
          append(src, { "data-domain": domain });
        }
      } catch {
        /* an invalid configured URL is skipped */
      }
    }
  }, []);
  return null;
}

"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Header, Footer } from "@/components/Layout";
import { siteConfig, type SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";

function isCurrent(pathname: string, href: string) {
  const p = (pathname || "/").replace(/\/$/, "") || "/";
  const h = href.replace(/\/$/, "") || "/";
  return p === h;
}

function Mark({ config }: { config: SiteConfig }) {
  return config.brandLogo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="brand-logo" src={config.brandLogo} alt="" width={28} height={28} />
  ) : (
    <span className="ae-mark" aria-hidden="true" />
  );
}

export function SiteHeader({ config = siteConfig, currentPath }: { config?: SiteConfig; currentPath?: string }) {
  const t = uiStringsFor(config.language);
  const pathname = usePathname();
  const cur = currentPath || pathname || "/";
  const links = (config.nav || [])
    .filter((n) => n.href !== "/")
    .slice(0, 4)
    .map((n) => (
      <Link key={n.href} href={n.href} aria-current={isCurrent(cur, n.href) ? "page" : undefined}>
        {n.label}
      </Link>
    ));
  return (
    <Header
      className="ae-header"
      brand={
        <Link href="/" className="ae-brand" aria-label={config.brandName}>
          <Mark config={config} />
          <span className="ae-brand-name">{config.brandName}</span>
        </Link>
      }
      links={links}
      actions={null}
      menuLabel={t.menuLabel}
    />
  );
}

export function SiteFooter({ config = siteConfig }: { config?: SiteConfig }) {
  const t = uiStringsFor(config.language);
  const groups = config.footerGroups || [];
  return (
    <Footer
      className="ae-footer"
      smallprint={
        <>
          {config.footerNote ? <p className="ae-footer-note">{config.footerNote}</p> : null}
          <p className="ae-footer-note">© {new Date().getFullYear()} {config.brandName}</p>
        </>
      }
    >
      <div className="ae-footer-group ae-footer-brand">
        <Link href="/" className="ae-brand" aria-label={config.brandName}>
          <Mark config={config} />
          <span className="ae-brand-name">{config.brandName}</span>
        </Link>
      </div>
      {groups.map((g, gi) => (
        <nav className="ae-footer-group" key={g.title || gi} aria-label={g.title || t.footerNavLabel}>
          <p className="ae-footer-heading">{g.title}</p>
          <ul>
            {(g.links || []).map((l) => (
              <li key={l.href}><Link href={l.href}>{l.label}</Link></li>
            ))}
          </ul>
        </nav>
      ))}
      <nav className="ae-footer-group" aria-label={t.footerNavLabel}>
        <p className="ae-footer-heading">{t.footerNavLabel}</p>
        <ul>
          <li><Link href="/contact/">{t.navContact}</Link></li>
          <li><Link href="/privacy/">Privacy</Link></li>
          <li><Link href="/terms/">Terms</Link></li>
          <li><Link href="/cookies/">Cookies</Link></li>
        </ul>
      </nav>
    </Footer>
  );
}

export function SiteChrome({ config = siteConfig, currentPath }: { config?: SiteConfig; currentPath?: string }) {
  return (
    <>
      <SiteHeader config={config} currentPath={currentPath} />
      <SiteFooter config={config} />
    </>
  );
}

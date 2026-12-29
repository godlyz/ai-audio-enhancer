import type { NativeRouteProps } from "./registry";
import { HeroTool } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { CopySections, ToolClosing, type CopySection } from "./PageBits";
import { ContactForm } from "@/components/site/ContactForm";
import { uiStringsFor } from "@/lib/ui-strings";
import { inline } from "@/components/Layout";
import { DataTable } from "./PageBits";

export default function ContactPage({ content }: NativeRouteProps) {
  const t = uiStringsFor("");
  const sections = (content.sections ?? []) as unknown as import("./PageBits").CopySection[];
  const first = sections.find((s) => s.id === "what-to-write");
  const rest = sections.filter((s) => s !== first) as CopySection[];
  return (
    <>
      <a className="ss-skip" href="#main">{t.skipToContent}</a>
      <SiteHeader />
      <main id="main" className="ae-page ae-contact">
        <HeroTool title={content.h1 ?? content.title} lead={content.heroText}>
          <div className="ae-contact-grid">
            {first ? (
              <div className="ae-contact-note">
                <h2 id="what-to-write">{first.title}</h2>
                {first.body ? <p>{inline(first.body)}</p> : null}
                {first.items?.length ? (
                  <ul>{first.items.map((it) => <li key={it.title ?? it.body}>{it.title ? <strong>{it.title}: </strong> : null}{inline(it.body)}</li>)}</ul>
                ) : null}
              </div>
            ) : null}
            <ContactForm language={"en"} />
          </div>
        </HeroTool>
        <article>
        <CopySections sections={rest} />
        </article>
      </main>
      <SiteFooter />
    </>
  );
}

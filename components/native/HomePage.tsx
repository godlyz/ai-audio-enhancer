import { HeroTool } from "@/components/Layout";
import { SiteHeader, SiteFooter, SiteChrome } from "@/components/site/SiteChrome";
import { EnhanceTool } from "@/components/site/EnhanceTool";
import { CopySections, ToolClosing } from "./PageBits";
import { uiStringsFor } from "@/lib/ui-strings";
import home from "@/content/home.json";
import siteConfig from "@/lib/site-config.json";

const SECTIONS = home.sections.filter((section) => section.id !== "start");
const CLOSING = home.sections.find((section) => section.id === "start");

export default function HomePage() {
  const t = uiStringsFor(siteConfig.language);
  return (
    <>
      <a className="ss-skip" href="#main">Skip to content</a>
      <SiteHeader />
      <main id="main">
        <HeroTool id="tool" title={home.h1} lead={home.heroText}>
          <EnhanceTool t={t} />
        </HeroTool>
        <CopySections sections={SECTIONS} faq={home.faq} cards={["what-it-fixes", "made-for"]} duos={[["how-to", "listen-for"], ["on-your-device", "made-for"], ["free-and-paid", "record-cleaner"], ["about", "faq"]]} />
        {CLOSING ? <ToolClosing id={CLOSING.id} title={CLOSING.title} line={CLOSING.body} label={t.backToTop} /> : null}
      </main>
      <SiteFooter />
    </>
  );
}

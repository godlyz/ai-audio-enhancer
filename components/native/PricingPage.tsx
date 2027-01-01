import type { ReactNode } from "react";
import type { NativeRouteProps } from "./registry";
import { Plans, PlanCard, inline } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { CopySections } from "./PageBits";

const PERIOD: Record<string, "month" | "year" | undefined> = { "Pro, billed yearly": "year", "Studio, billed yearly": "year" };
const NAME: Record<string, string> = { "Pro, billed yearly": "Pro", "Studio, billed yearly": "Studio" };
const PRICE: Record<string, [string, string, string]> = {
  "Free": ["$0", "", ""],
  "Pro": ["$4.99", "/mo", "first month, then $9.99 a month · cancel any time"],
  "Pro, billed yearly": ["$4.92", "/mo", "billed $59 a year · cancel any time"],
  "Studio": ["$19.99", "/mo", "cancel any time"],
  "Studio, billed yearly": ["$8.25", "/mo", "billed $99 a year · cancel any time"],
  "60-Minute Pack": ["$4.99", "", "60 file minutes, paid once"],
};

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  const sections = content.sections ?? [];
  const plans = sections.find((s) => s.id === "plans");
  const comparison = sections.find((s) => s.id === "comparison") as (typeof sections)[number] & { table?: { lastCheckedAt?: string } };
  const other = sections.filter((s) => s.id !== "plans" && s.id !== "comparison");
  const renderBody = (md: string): ReactNode => inline(md);

  return (
    <>
      <a className="ss-skip" href="#main">{content.title}</a>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main" className="ae-page ae-pricing">
        <header className="ae-page-head">
          <h1>{content.h1}</h1>
          <p>{renderCopy(content.heroText)}</p>
        </header>

        <section className="ae-section" id="plans" aria-labelledby="ae-plans-title">
          <h2 id="ae-plans-title">{plans?.title}</h2>
          <p className="ae-lede">{inline(plans?.body ?? "")}</p>
          <Plans periods={{ month: "Monthly", year: "Yearly" }}>
            {(plans?.items ?? []).map((item) => {
              const [price, per, terms] = PRICE[item.title] ?? ["", "", ""];
              const free = item.title === "Free";
              return (
                <PlanCard
                  key={item.title}
                  name={NAME[item.title] ?? item.title}
                  price={price}
                  period={per}
                  terms={terms}
                  featured={item.title === "Pro"}
                  billing={PERIOD[item.title]}
                  features={[renderBody(item.body)]}
                  action={
                    free ? (
                      <a className="ss-btn ss-btn-primary" href="/#tool">
                        Clean a recording free
                      </a>
                    ) : (
                      <span className="ae-soon">Coming soon</span>
                    )
                  }
                />
              );
            })}
          </Plans>
        </section>

        {comparison?.table ? (
          <section className="ae-section ae-compare" id="comparison" aria-labelledby="ae-compare-title">
            <h2 id="ae-compare-title">{comparison.title}</h2>
            <p className="ae-lede">{inline(comparison.body ?? "")}</p>
            {comparison.table.lastCheckedAt ? (
              <p className="ae-checked">
                Checked <time dateTime={comparison.table.lastCheckedAt}>{comparison.table.lastCheckedAt}</time>
              </p>
            ) : null}
            <div className="ss-scroll">
              <table>
                <caption>{comparison.table.caption}</caption>
                <thead>
                  <tr>
                    {comparison.table.columns.map((c) => (
                      <th key={c} scope="col">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {comparison.table.rows.map((row) => (
                    <tr key={row.recordKey ?? row.cells[0]}>
                      {row.cells.map((cell, i) => (i === 0 ? <th key={i} scope="row">{cell}</th> : <td key={i}>{cell}</td>))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <CopySections sections={other} faq={content.faq} />
      </main>
      <SiteFooter config={config} />
    </>
  );
}


function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}

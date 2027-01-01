import type { ReactNode } from "react";
import { Section, Points, Cards, Faq, Closing, inline } from "@/components/Layout";

export type CopyItem = { title?: string; text?: string; body?: string; items?: CopyItem[]; table?: CopyTable };
export type CopyTable = {
  caption?: string;
  columns: string[];
  rows: { cells: ReactNode[] }[];
  lastCheckedAt?: string;
};
export type CopySection = {
  id: string;
  title: string;
  body?: string;
  lead?: string;
  items?: CopyItem[];
  steps?: CopyItem[];
  table?: CopyTable;
  image?: { src: string; alt: string; caption?: string } | null;
  video?: unknown;
};

/** A data table in the kit's scroll box; its check date, when the copy carries one, is stated once beside it. */
export function DataTable({ table }: { table: CopyTable }) {
  return (
    <div className="ss-table-wrap">
      {table.lastCheckedAt ? (
        <p className="ae-checked">Checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>.</p>
      ) : null}
      <div className="ss-scroll">
        <table>
          {table.caption ? <caption>{table.caption}</caption> : null}
          <thead>
            <tr>{table.columns.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index}>
                {row.cells.map((cell, cellIndex) => cellIndex === 0 ? <th key={cellIndex} scope="row">{cell}</th> : <td key={cellIndex}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * A page's sections in content order: a reading column for prose, Points or Cards for item lists, steps as an
 * ordered list, a table, and the FAQ rows in the section whose id is `faq`. `cards` names the ids set as cards.
 */
export function CopySections({ sections, faq, cards = [], duos = [] }: { sections: CopySection[]; faq?: { question: string; answer: string }[]; cards?: string[]; duos?: [string, string][] }) {
  const render = (section: CopySection) => {
        const items = (section.items ?? []).map((item, index) => ({ title: item.title, text: item.text ?? item.body, key: `${section.id}-${index}` }));
        const steps = section.steps ?? [];
        const body = section.body ? <p>{inline(section.body)}</p> : null;
        return (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.lead ? <p>{inline(section.lead)}</p> : null}
            {body}
            {steps.length ? (
              <Points items={steps.map((step, index) => ({ key: `${section.id}-s${index}`, title: step.title, text: step.text ?? step.body }))} ordered />
            ) : null}
            {items.length && !steps.length ? (
              cards.includes(section.id) ? (
                <Cards>
                  {items.map((item) => (
                    <article className="ae-card" key={item.key}>
                      {item.title ? <h3>{item.title}</h3> : null}
                      {item.text ? <p>{inline(item.text)}</p> : null}
                    </article>
                  ))}
                </Cards>
              ) : (
                <Points items={items} />
              )
            ) : null}
            {section.table ? <DataTable table={section.table} /> : null}
            {section.image?.src ? (
              <figure className="ae-figure">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={section.image.src} alt={section.image.alt} loading="lazy" />
                {section.image.caption ? <figcaption>{section.image.caption}</figcaption> : null}
              </figure>
            ) : null}
            {section.id === "faq" && faq?.length ? <Faq items={faq} /> : null}
          </Section>
        );
  };
  /* Pairs named by the page set two short adjacent sections side by side at
     desktop width (a layout change only: ids, order and every sentence stay). */
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < sections.length) {
    const section = sections[index];
    const next = sections[index + 1];
    const duo = next ? duos.find(([first, second]) => first === section.id && second === next.id) : undefined;
    if (duo) {
      blocks.push(
        <div className="ae-duo" key={duo.join("-")}>
          {render(section)}
          {render(next)}
        </div>
      );
      index += 2;
    } else {
      blocks.push(render(section));
      index += 1;
    }
  }
  return <>{blocks}</>;
}

/** The page's last section: one action in the tool's own verb, back to this page's tool. */
export function ToolClosing({ id, title, line, label }: { id: string; title: string; line?: string; label: string }) {
  return (
    <Closing id={id} title={title} line={line} action={<a className="ss-primary ae-button-link" href="#tool">{label}</a>} />
  );
}

/** One copy section under its own id (the page file names the id, so every approved section has its anchor). */
export function CopySectionView({ id, section, faq }: { id: string; section: CopySection; faq?: { question: string; answer: string }[] }) {
  return <CopySections sections={[{ ...section, id }]} faq={section.id === "faq" ? faq : undefined} />;
}

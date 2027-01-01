// Shared inner-page pieces (server components): the hero band every page
// opens with, the CTA renderer for a page's approved ctas, a generic section
// renderer driven by the page's approved content, and the mapping from the
// route's SiteConfig to the chrome's prop shape.
import Link from "next/link";
import type { ReactNode } from "react";

import { Points, Section } from "../../components/Layout";
import type { PageCta, PageSection, PageTable } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";

import type { ChromeConfig } from "../site/SiteChrome";
import "./inner.css";

export function chromeConfigFrom(config: SiteConfig): ChromeConfig {
  return {
    brandLogo: config.brandLogo ?? null,
    nav: config.nav ?? [],
    footerGroups: config.footerGroups ?? [],
    footerNote: config.footerNote ?? "",
  };
}

export function PageHero({ kicker, title, lead, aside }: { kicker: string; title: string; lead?: string; aside?: ReactNode }) {
  return (
    <div className="pg-hero">
      <div className={`ss-container pg-hero-grid${aside ? " pg-with-aside" : ""}`}>
        <div>
          <p className="pg-kicker">{kicker}</p>
          <h1 className="pg-title">{title}</h1>
          {lead ? <p className="pg-lead">{lead}</p> : null}
        </div>
        {aside ? <div>{aside}</div> : null}
      </div>
    </div>
  );
}

export function CtaLink({ cta }: { cta: PageCta }) {
  // Free-first launch: paid plans stay listed as "Coming soon" with nothing
  // to buy today. No checkout control renders anywhere.
  if (cta.action === "checkout" && cta.product) {
    return <span className="pg-checkout-note">Coming soon</span>;
  }
  return (
    <Link className={`pg-btn ${cta.primary ? "pg-btn-primary" : "pg-btn-ghost"}`} href={cta.href}>
      {cta.label}
    </Link>
  );
}

export function CtaRow({ ctas, className }: { ctas: readonly PageCta[]; className?: string }) {
  return (
    <div className={`pg-cta-row${className ? ` ${className}` : ""}`}>
      {ctas.map((cta) => (
        <CtaLink key={cta.label} cta={cta} />
      ))}
    </div>
  );
}

/** One dated comparison table: columns, rows with the first cell as row
 * header, and the check date shown once under the table. */
export function SectionTable({ table }: { table: PageTable }) {
  return (
    <>
      <div className="ss-scroll">
        <table className="ss-table">
          {table.caption ? <caption>{table.caption}</caption> : null}
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.cells[0]}>
                <th scope="row">{row.cells[0]}</th>
                {row.cells.slice(1).map((cell, index) => (
                  // eslint-disable-next-line react/no-array-index-key
                  <td key={index}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.lastCheckedAt ? (
        <p className="pg-table-note pg-checked">
          Checked against the payment platform on <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>.
        </p>
      ) : null}
    </>
  );
}

/** The approved copy for one section, rendered in the section's own order. */
export function ContentSection({
  section,
  band,
  aside,
}: {
  section: PageSection;
  band?: boolean;
  aside?: ReactNode;
}) {
  return (
    <Section id={section.id} title={section.title} lead={section.body} band={band} aside={aside}>
      {section.table ? <SectionTable table={section.table} /> : null}
      {section.steps ? (
        <Points ordered items={section.steps.map((step) => ({ title: step.title, body: step.body }))} />
      ) : null}
      {section.items ? <Points items={section.items.map((item) => ({ title: item.title, body: item.body }))} /> : null}
    </Section>
  );
}

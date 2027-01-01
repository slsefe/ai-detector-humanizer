// Methodology: a long read on what the score measures. The first section
// carries the worked percentage-point example beside the text; the rest are
// plain reading sections; the FAQ and the tool CTA close the page.
import { Closing, Faq, Section } from "../../components/Layout";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";

import { chromeConfigFrom, ContentSection, CtaRow, PageHero } from "./inner";
import type { NativeRouteProps } from "./registry";

/** The percentage-point arithmetic from the page's example, drawn as two
 * readings of the same draft on one scale. A sample, marked as one. */
function WorkedExample() {
  return (
    <div className="pg-meter" data-shipsite-sample>
      <p className="pg-meter-title">Worked example</p>
      <div className="pg-meter-row">
        <span className="pg-meter-label">Before rewrite</span>
        <div
          className="pg-meter-track"
          role="img"
          aria-label="Before the rewrite the detector read 85 percent AI."
        >
          <div className="pg-meter-fill pg-before" style={{ width: "85%" }} />
        </div>
        <span className="pg-meter-value">85% AI</span>
      </div>
      <div className="pg-meter-row">
        <span className="pg-meter-label">After rewrite</span>
        <div
          className="pg-meter-track"
          role="img"
          aria-label="After the rewrite the detector read 70 percent AI."
        >
          <div className="pg-meter-fill pg-after" style={{ width: "70%" }} />
        </div>
        <span className="pg-meter-value">70% AI</span>
      </div>
      <p className="pg-meter-delta">−15 percentage points</p>
      <p className="pg-meter-caption">
        Same draft, same detector version, before and after one rewrite: the score moved 15 percentage points
        down. The change is counted in percentage points against the first reading — not as “15% better”.
      </p>
    </div>
  );
}

export default function MethodologyPage({ route, content, config }: NativeRouteProps) {
  const chrome = chromeConfigFrom(config);
  return (
    <SiteFrame>
      <SiteHeader config={chrome} currentPath={route.path} />
      <main id="main">
        <PageHero kicker="Methodology" title={content.h1} lead={content.heroText} />
        {content.sections.map((section, index) => (
          <ContentSection
            key={section.id}
            section={section}
            band={index % 2 === 1}
            aside={section.id === "what-it-measures" ? <WorkedExample /> : undefined}
          />
        ))}
        {content.faq && content.faq.length > 0 ? (
          <Section id="methodology-faq" title="Questions this page answers" band>
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Closing id="try-it" title="See the readings on your own draft" action={<CtaRow ctas={content.ctas} />} />
      </main>
      <SiteFooter config={chrome} />
    </SiteFrame>
  );
}

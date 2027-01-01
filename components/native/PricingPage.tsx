// Pricing: the billing toggle and plan cards first, then the one comparison
// table and the billing FAQ. Purchase buttons point straight at each tier's
// checkout route and step aside when checkout is not connected.
import { Closing, Faq, PlanCard, Plans, Section } from "../../components/Layout";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";

import { chromeConfigFrom, CtaRow, PageHero, SectionTable } from "./inner";
import type { NativeRouteProps } from "./registry";

/** The worked percentage-point example as bars: the product's own result,
 * beside the plans and the comparison that sell it. A sample, marked as one. */
function WorkedScore() {
  return (
    <figure className="pg-meter" data-shipsite-sample>
      <p className="pg-meter-title">What one rewrite does to a score</p>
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
      <figcaption className="pg-meter-caption">
        A sample, not a promise: the same 46-word draft read before and after one rewrite. The full worked example
        is on <a href="/methodology/">how the score is checked</a>.
      </figcaption>
    </figure>
  );
}

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  const chrome = chromeConfigFrom(config);
  const t = uiStringsFor();
  const plans = content.sections.find((section) => section.id === "plans");
  const comparison = content.sections.find((section) => section.id === "comparison");
  const faqSection = content.sections.find((section) => section.id === "faq");
  const items = plans?.items ?? [];
  const itemFor = (name: string) => items.find((item) => item.title === name);
  const free = itemFor("Free");
  const pro = itemFor("Pro");
  const proYearly = itemFor("Pro yearly");
  const pack = itemFor("Credit pack");

  return (
    <SiteFrame>
      <SiteHeader config={chrome} currentPath={route.path} />
      <main id="main">
        <PageHero kicker="Pricing" title={content.h1} lead={content.heroText} />

        <Section id="plans" title={plans?.title} lead={plans?.body} band>
          <Plans periods={{ month: "Monthly", year: "Yearly", label: "Billing period" }}>
            <PlanCard
              name="Free"
              price="$0"
              period={t.forms.pricingFreePeriod}
              features={free ? [free.body] : []}
              action={
                <a className="pg-btn pg-btn-ghost" href="/">
                  {content.ctas.find((cta) => cta.href === "/")?.label ?? "Use the free tool"}
                </a>
              }
            />
            <PlanCard
              name="Pro"
              price="$5"
              period="per month"
              terms="320 cloud generations, reset monthly"
              features={pro ? [pro.body] : []}
              featured
              billing="month"
              action={<span className="pg-checkout-note">Coming soon</span>}
            />
            <PlanCard
              name="Pro yearly"
              price="$50"
              period="per year"
              terms="$4.17 a month, save 17%"
              features={proYearly ? [proYearly.body] : []}
              featured
              billing="year"
              action={<span className="pg-checkout-note">Coming soon</span>}
            />
            <PlanCard
              name="Credit pack"
              price="$2.99"
              period="once"
              terms="80 cloud generations, never expire"
              features={pack ? [pack.body] : []}
              action={<span className="pg-checkout-note">Coming soon</span>}
            />
          </Plans>
        </Section>

        {comparison?.table ? (
          <Section id="comparison" title={comparison.title} lead={comparison.body}>
            <SectionTable table={comparison.table} />
            <WorkedScore />
          </Section>
        ) : null}

        {faqSection && content.faq && content.faq.length > 0 ? (
          <Section id={faqSection.id} title={faqSection.title} lead={faqSection.body} band>
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}

        <Closing id="start-free" title="Start with the free tool" action={<CtaRow ctas={content.ctas} />} />
      </main>
      <SiteFooter config={chrome} />
    </SiteFrame>
  );
}

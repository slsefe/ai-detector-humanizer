// Pricing: the billing toggle and plan cards first, then the one comparison
// table and the billing FAQ. Purchase buttons point straight at each tier's
// checkout route and step aside when checkout is not connected.
import { Closing, Faq, PlanCard, Plans, Section } from "../../components/Layout";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";

import { CheckoutLink } from "./checkout-link";
import { chromeConfigFrom, CtaRow, PageHero, SectionTable } from "./inner";
import type { NativeRouteProps } from "./registry";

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
              action={<CheckoutLink tier="pro" label="Get Pro" primary />}
            />
            <PlanCard
              name="Pro yearly"
              price="$50"
              period="per year"
              terms="$4.17 a month, save 17%"
              features={proYearly ? [proYearly.body] : []}
              featured
              billing="year"
              action={<CheckoutLink tier="pro-annual" label="Get Pro yearly" />}
            />
            <PlanCard
              name="Credit pack"
              price="$2.99"
              period="once"
              terms="80 cloud generations, never expire"
              features={pack ? [pack.body] : []}
              action={<CheckoutLink tier="pack" label="Buy credit pack" />}
            />
          </Plans>
        </Section>

        {comparison?.table ? (
          <Section id="comparison" title={comparison.title} lead={comparison.body}>
            <SectionTable table={comparison.table} />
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

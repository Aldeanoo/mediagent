import { Fraunces } from "next/font/google";
import { ArrowDown, ArrowUpRight, Check } from "lucide-react";
import { getDictionary, getSectionAnchor, type Locale } from "@/lib/i18n";
import { Laptop, LaptopCapture, Phone } from "./devices";
import { ReelPlayer } from "./footage";
import { ProductionJourney, VerticalHeroPreview } from "./production-journey";
import { publicSchema } from "./public-metadata";
import { SiteFooter, SiteHeader } from "./site-chrome";
import type { LocalizedVertical } from "./verticals";

const italicFont = Fraunces({
  subsets: ["latin"],
  style: "italic",
  weight: "500",
  variable: "--lp-font-italic",
  display: "swap",
});

export function VerticalPage({
  vertical,
  locale = vertical.locale,
  suggestedLocale = null,
}: {
  vertical: LocalizedVertical;
  locale?: Locale;
  suggestedLocale?: Locale | null;
}) {
  const dict = getDictionary(locale);
  const copy = dict.verticalPage;
  const route = { kind: "vertical", verticalId: vertical.id } as const;
  const exampleAnchor = getSectionAnchor("example", locale);
  const workflowAnchor = getSectionAnchor("workflow", locale);
  const schema = publicSchema(
    route,
    locale,
    dict.meta.verticalTitleTemplate(vertical.plural.toLowerCase()),
    vertical.intro,
  );

  return (
    <div className={`lp-root ${italicFont.variable}`}>
      <SiteHeader
        locale={locale}
        route={route}
        vertical={vertical}
        suggestedLocale={suggestedLocale}
      />
      <main id="main-content" tabIndex={-1}>
        <section className="lp-vertical-hero lp-wrap">
          <div className="lp-vertical-copy">
            <h1>
              {vertical.title} <em>{vertical.accent}</em>
            </h1>
            <p>{vertical.intro}</p>
            <div className="lp-actions">
              <a className="lp-button lp-button-dark" href="/auth/register">
                {copy.primaryCta} <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <a className="lp-button lp-button-light" href={`#${exampleAnchor}`}>
                {copy.secondaryCta} <ArrowDown size={16} aria-hidden="true" />
              </a>
            </div>
          </div>
          <figure className="lp-vertical-feature">
            {vertical.isReal ? (
              <div className="lp-vertical-devices">
                <Laptop kind="graphite">
                  <LaptopCapture view="studio" alt={copy.realFeatureAlt} hero />
                </Laptop>
                <Phone>
                  <ReelPlayer locale={locale} />
                </Phone>
              </div>
            ) : (
              <VerticalHeroPreview vertical={vertical} locale={locale} />
            )}
            <figcaption>
              {vertical.isReal ? copy.realFeatureCaption : copy.illustrativeCaption}
            </figcaption>
          </figure>
        </section>

        <section id={exampleAnchor} className="lp-section lp-vertical-story">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2>
                {copy.storyTitleLead} <em>{copy.storyTitleAccent}</em>
              </h2>
              <p>
                {vertical.isReal ? copy.realStorySubtitle : copy.illustrativeStorySubtitle}
              </p>
            </div>
            <div className="lp-vertical-columns">
              <div>
                <h3>{copy.columnProblems}</h3>
                <ul>
                  {vertical.problems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>{copy.columnReels}</h3>
                <ul>
                  {vertical.reels.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3>{copy.columnRules}</h3>
                <ul>
                  {vertical.rules.map((item) => (
                    <li key={item}>
                      <Check size={18} aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section id={workflowAnchor} className="lp-workflow lp-section">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2>
                {copy.workflowTitleLead} <em>{copy.workflowTitleAccent}</em>
              </h2>
              <p>{copy.workflowSubtitle}</p>
            </div>
            <ProductionJourney locale={locale} vertical={vertical} />
          </div>
        </section>

        <section className="lp-close lp-section">
          <div className="lp-wrap">
            <h2>
              {copy.closeTitleLead} <em>{copy.closeTitleAccent}</em>
            </h2>
            <a className="lp-button lp-button-dark" href="/auth/register">
              {copy.closeCta} <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} route={route} vertical={vertical} />
      <script src="/landing/footage.js" defer />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
      />
    </div>
  );
}

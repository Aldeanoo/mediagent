/* eslint-disable @next/next/no-img-element -- The landing serves pre-encoded WebP assets. */
import { Fraunces } from "next/font/google";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, Clapperboard, Film, PanelsTopLeft, Terminal } from "lucide-react";
import { getDictionary, getSectionAnchor, type Locale } from "@/lib/i18n";
import { isMockMode } from "@/lib/env";
import { Laptop, LaptopCapture, Phone } from "./devices";
import { OvenReveal, ReelPlayer } from "./footage";
import { ProductionJourney } from "./production-journey";
import { publicSchema } from "./public-metadata";
import { repository, SiteFooter, SiteHeader } from "./site-chrome";

const italicFont = Fraunces({
  subsets: ["latin"],
  style: "italic",
  weight: "500",
  variable: "--lp-font-italic",
  display: "swap",
});

function ExampleLabel({ badge, name }: { badge: string; name: string }) {
  return (
    <span className="lp-example">
      <span>{badge}</span>
      <span translate="no">{name}</span>
    </span>
  );
}

function CraftSeal({ text }: { text: string }) {
  return (
    <div className="lp-seal" aria-hidden="true">
      <svg viewBox="0 0 100 100" width="100" height="100">
        <defs>
          <path id="lp-seal-track" d="M 50,50 m -35,0 a 35,35 0 1,1 70,0 a 35,35 0 1,1 -70,0" />
        </defs>
        <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeOpacity=".24" />
        <circle cx="50" cy="50" r="27" fill="none" stroke="currentColor" strokeOpacity=".24" />
        <text>
          <textPath href="#lp-seal-track" textLength="213">
            {text}
          </textPath>
        </text>
      </svg>
      <Clapperboard size={20} />
    </div>
  );
}

export function LandingPageView({
  locale,
  suggestedLocale = null,
}: {
  locale: Locale;
  suggestedLocale?: Locale | null;
}) {
  const mock = isMockMode();
  const dict = getDictionary(locale);
  const copy = dict.landing;
  const route = { kind: "landing" } as const;
  const workflowAnchor = getSectionAnchor("workflow", locale);
  const exampleAnchor = getSectionAnchor("example", locale);
  const accessAnchor = getSectionAnchor("access", locale);
  const schema = publicSchema(route, locale, dict.meta.siteName, dict.meta.landingDescription);

  return (
    <div className={`lp-root ${italicFont.variable}`}>
      <SiteHeader locale={locale} route={route} suggestedLocale={suggestedLocale} />

      <main id="main-content" tabIndex={-1}>
        <section className="lp-hero lp-wrap" aria-labelledby="lp-title">
          <div className="lp-hero-copy">
            <h1 id="lp-title">
              {copy.heroTitleLead} <em>{copy.heroTitleAccent}</em>
            </h1>
            <p>{copy.heroSubtitle}</p>
            <div className="lp-actions">
              <a className="lp-button lp-button-dark" href="/auth/register">
                {copy.heroPrimaryCta} <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <a className="lp-button lp-button-light" href={mock ? "/app" : `#${exampleAnchor}`}>
                {mock ? copy.heroSecondaryMock : copy.heroSecondaryLive}
                {mock ? (
                  <ArrowUpRight size={16} aria-hidden="true" />
                ) : (
                  <ArrowDown size={16} aria-hidden="true" />
                )}
              </a>
            </div>
          </div>

          <div className="lp-hero-stage">
            <svg className="lp-connections" viewBox="0 0 1200 480" preserveAspectRatio="none" aria-hidden="true">
              <path d="M92 154C92 260 219 273 320 273M1091 341c-16 58-91 45-168 45" />
              <circle cx="320" cy="273" r="3" />
              <circle cx="923" cy="386" r="3" />
            </svg>
            <div className="lp-callout lp-callout-preview">
              <span className="lp-callout-icon">
                <Film size={16} aria-hidden="true" />
              </span>
              <div>
                <strong>{copy.calloutPreviewTitle}</strong>
                <span>{copy.calloutPreviewSubtitle}</span>
              </div>
            </div>
            <CraftSeal text={copy.craftSealText} />
            <div className="lp-hero-laptop">
              <Laptop kind="silver">
                <LaptopCapture view="studio" alt={copy.heroStudioAlt} hero />
              </Laptop>
            </div>
            <div className="lp-hero-phone">
              <Phone>
                <ReelPlayer locale={locale} />
              </Phone>
            </div>
            <div className="lp-callout lp-callout-final">
              <span className="lp-callout-icon">
                <Check size={16} aria-hidden="true" />
              </span>
              <div>
                <strong>{copy.calloutFinalTitle}</strong>
                <span>{copy.calloutFinalSubtitle}</span>
              </div>
            </div>
          </div>

          <div className="lp-hero-index">
            <ExampleLabel badge={copy.exampleBadge} name={copy.exampleBusinessName} />
            <span className="lp-index-reel">
              <span lang="it">Dal banco al forno</span> <span aria-hidden="true">/</span> {copy.indexReelType}
            </span>
          </div>
        </section>

        <section id={workflowAnchor} className="lp-workflow lp-section" aria-labelledby="lp-flow-title">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2 id="lp-flow-title">
                {copy.workflowTitleLead} <em>{copy.workflowTitleAccent}</em>
              </h2>
              <p>{copy.workflowSubtitle}</p>
            </div>
            <ProductionJourney locale={locale} />
          </div>
        </section>

        <section id={exampleAnchor} className="lp-story lp-section" aria-labelledby="lp-story-title">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2 id="lp-story-title">
                {copy.storyTitleLead} <em>{copy.storyTitleAccent}</em>
              </h2>
              <p>{copy.storySubtitle}</p>
            </div>
            <div className="lp-oven">
              <OvenReveal locale={locale} />
              <div className="lp-oven-copy">
                <ExampleLabel badge={copy.exampleBadge} name={copy.exampleBusinessName} />
                <blockquote>{copy.ovenQuote}</blockquote>
                <p>{copy.ovenQuoteCaption}</p>
              </div>
            </div>
            <div className="lp-edit">
              <div className="lp-edit-frames">
                <figure>
                  <img
                    src="/landing/revision-1.webp"
                    width="640"
                    height="320"
                    alt={copy.revision1Alt}
                    loading="lazy"
                    decoding="async"
                  />
                  <figcaption>{copy.revision1Caption}</figcaption>
                </figure>
                <figure>
                  <img
                    src="/landing/revision-2.webp"
                    width="640"
                    height="320"
                    alt={copy.revision2Alt}
                    loading="lazy"
                    decoding="async"
                  />
                  <figcaption>{copy.revision2Caption}</figcaption>
                </figure>
              </div>
              <div className="lp-rule">
                <span className="lp-rule-icon">
                  <Check size={18} aria-hidden="true" />
                </span>
                <div>
                  <h3>{copy.learnedRuleTitle}</h3>
                  <p>{copy.learnedRuleBody}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id={accessAnchor} className="lp-access lp-section" aria-labelledby="lp-access-title">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2 id="lp-access-title">
                {copy.accessTitleLead} <em>{copy.accessTitleAccent}</em>
              </h2>
              <p>{copy.accessSubtitle}</p>
            </div>
            <div className="lp-entry-list">
              <article className="lp-entry">
                <div className="lp-entry-heading">
                  <Terminal size={24} aria-hidden="true" />
                  <h3>{copy.accessItems.repo.title}</h3>
                </div>
                <div>
                  <p>{copy.accessItems.repo.body}</p>
                  <code translate="no">pnpm --filter @mos/mcp start</code>
                </div>
                <a className="lp-text-link" href={repository}>
                  {copy.accessItems.repo.cta} <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </article>
              <article className="lp-entry">
                <div className="lp-entry-heading">
                  <PanelsTopLeft size={24} aria-hidden="true" />
                  <h3>{copy.accessItems.web.title}</h3>
                </div>
                <p>{copy.accessItems.web.body}</p>
                <a className="lp-text-link" href={mock ? "/app" : "/auth/login"}>
                  {copy.accessItems.web.cta} <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </article>
              <article className="lp-entry">
                <div className="lp-entry-heading">
                  <Clapperboard size={24} aria-hidden="true" />
                  <h3>{copy.accessItems.panel.title}</h3>
                </div>
                <div>
                  <p>{copy.accessItems.panel.body}</p>
                  <code translate="no">apps/deska-panel</code>
                </div>
                <a className="lp-text-link" href="https://www.deska.dev/docs/panel-debugging">
                  {copy.accessItems.panel.cta} <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </article>
            </div>
          </div>
        </section>

        <section className="lp-close lp-section" aria-labelledby="lp-close-title">
          <div className="lp-wrap">
            <h2 id="lp-close-title">
              {copy.closeTitleLead} <em>{copy.closeTitleAccent}</em>
            </h2>
            <a className="lp-button lp-button-dark" href="/auth/register">
              {copy.closeCta} <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} route={route} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
      />
      <script src="/landing/footage.js" defer />
    </div>
  );
}

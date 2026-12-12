/* eslint-disable @next/next/no-img-element -- The landing serves pre-encoded WebP assets. */
"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookMarked,
  Check,
  Clapperboard,
  Film,
  FolderInput,
  Lock,
} from "lucide-react";
import { getDictionary, type Locale } from "@/lib/i18n";
import { LaptopCapture } from "./devices";
import type { LocalizedVertical } from "./verticals";

const stepIcons = [FolderInput, Clapperboard, BookMarked, BarChart3] as const;
const fuocoCaptureViews = ["overview", "studio", "rules", "analytics"] as const;
const fuocoThumbs = [
  "/landing/revision-1.webp",
  "/landing/revision-2.webp",
  "/demo/studio/v2-sb-05.webp",
] as const;

export function VerticalHeroPreview({ vertical, locale }: { vertical: LocalizedVertical; locale: Locale }) {
  const dict = getDictionary(locale);
  const templates = dict.journey.verticalStepTemplates;
  return (
    <div className="lp-preview">
      <div className="lp-preview-top">
        <Clapperboard size={16} aria-hidden="true" />
        <span>{dict.journey.fuocoSteps[1].shortTitle}</span>
        <span className="lp-preview-top-meta">{vertical.name}</span>
      </div>
      <div className="lp-preview-body">
        <strong>{vertical.reels[0]}</strong>
        <ol className="lp-preview-timeline">
          {vertical.shots.map((shot, index) => (
            <li key={shot}>
              <span aria-hidden="true">0{index + 1}</span>
              {shot}
            </li>
          ))}
        </ol>
        <div className="lp-preview-tags">
          {templates.planQaTags.map((tag) => (
            <span key={tag} className="lp-preview-tag">
              <Check size={13} aria-hidden="true" />
              {tag}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function VerticalStageVisual({
  stepIndex,
  vertical,
  locale,
}: {
  stepIndex: number;
  vertical: LocalizedVertical;
  locale: Locale;
}) {
  const dict = getDictionary(locale);
  const templates = dict.journey.verticalStepTemplates;

  if (stepIndex === 0) {
    return (
      <div className="lp-vstage">
        <div className="lp-vstage-bar">
          <span className="lp-vstage-pill">
            <Lock size={13} aria-hidden="true" />
            {templates.importReadOnlyTag}
          </span>
          <span className="lp-vstage-meta">{vertical.name}</span>
        </div>
        <p className="lp-vstage-heading">{templates.importHeading}</p>
        <ol className="lp-vstage-shots">
          {vertical.shots.map((shot, idx) => (
            <li key={shot}>
              <span className="lp-vstage-num" aria-hidden="true">0{idx + 1}</span>
              <Film size={15} aria-hidden="true" />
              <span>{shot}</span>
            </li>
          ))}
        </ol>
        <p className="lp-vstage-foot">{templates.importShotCountLabel}</p>
      </div>
    );
  }

  if (stepIndex === 1) {
    return (
      <div className="lp-vstage">
        <div className="lp-vstage-bar">
          <span className="lp-vstage-pill">
            <Clapperboard size={13} aria-hidden="true" />
            720p
          </span>
          <span className="lp-vstage-meta">{vertical.reels[0]}</span>
        </div>
        <p className="lp-vstage-heading">{templates.planHeading}</p>
        <ol className="lp-vstage-timeline">
          {vertical.shots.map((shot, idx) => (
            <li key={shot} className={idx === 0 ? "is-lead" : undefined}>
              <span className="lp-vstage-num" aria-hidden="true">0{idx + 1}</span>
              <span>{shot}</span>
            </li>
          ))}
        </ol>
        <ul className="lp-vstage-checks">
          {templates.planQaTags.map((tag) => (
            <li key={tag}>
              <Check size={14} aria-hidden="true" />
              {tag}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (stepIndex === 2) {
    return (
      <div className="lp-vstage">
        <div className="lp-vstage-bar">
          <span className="lp-vstage-pill">
            <BookMarked size={13} aria-hidden="true" />
            v1 → v2
          </span>
          <span className="lp-vstage-meta">{vertical.name}</span>
        </div>
        <p className="lp-vstage-heading">{templates.ruleHeading}</p>
        <div className="lp-vstage-diff">
          <div className="lp-vstage-note">
            <span>{templates.ruleNoteLabel}</span>
            <blockquote>{vertical.chat}</blockquote>
          </div>
          <div className="lp-vstage-saved">
            <span>
              <Check size={14} aria-hidden="true" />
              {templates.ruleSavedLabel}
            </span>
            <p>{vertical.rules[0]}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="lp-vstage">
      <div className="lp-vstage-bar">
        <span className="lp-vstage-pill">
          <BarChart3 size={13} aria-hidden="true" />
          {vertical.plural}
        </span>
        <span className="lp-vstage-meta">{dict.journey.illustrativeBadge}</span>
      </div>
      <p className="lp-vstage-heading">{templates.publishHeading}</p>
      <ul className="lp-vstage-checklist">
        {templates.publishChecklist.map((item) => (
          <li key={item}>
            <span className="lp-vstage-check-icon" aria-hidden="true">
              <Check size={14} />
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
      <p className="lp-vstage-foot">{templates.publishFootnote}</p>
    </div>
  );
}

export function ProductionJourney({
  locale,
  vertical,
}: {
  locale: Locale;
  vertical?: LocalizedVertical;
}) {
  const dict = getDictionary(locale);
  const journey = dict.journey;
  const steps = journey.fuocoSteps;
  const isReal = !vertical || vertical.isReal;

  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectStep = (nextIndex: number, moveFocus = false) => {
    const bounded = ((nextIndex % steps.length) + steps.length) % steps.length;
    setActiveIndex(bounded);
    if (moveFocus) {
      tabRefs.current[bounded]?.focus();
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectStep(index + 1, true);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectStep(index - 1, true);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectStep(0, true);
    } else if (event.key === "End") {
      event.preventDefault();
      selectStep(steps.length - 1, true);
    }
  };

  const getStepHeadline = (index: number) => {
    const base = steps[index]!;
    if (isReal || !vertical) return base.headline;
    if (index === 0) return vertical.problems[0];
    if (index === 1) return `${vertical.reels[0]} · 720p`;
    if (index === 2) return vertical.rules[0];
    return base.headline;
  };

  const getStepBody = (index: number) => {
    const base = steps[index]!;
    if (isReal || !vertical) return base.body;
    if (index === 0) return base.body;
    if (index === 1) return vertical.intro;
    if (index === 2) return vertical.rules[1];
    return base.body;
  };

  return (
    <div className="lp-journey">
      <div className="lp-journey-rail" aria-hidden="true">
        <span
          className="lp-journey-progress"
          style={{ transform: `scaleX(${(activeIndex + 1) / steps.length})` }}
        />
      </div>

      <div className="lp-journey-tabs" role="tablist" aria-label={journey.tablistAriaLabel}>
        {steps.map((step, index) => {
          const Icon = stepIcons[index]!;
          const selected = index === activeIndex;
          return (
            <button
              key={step.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`lp-journey-tab-${step.id}`}
              aria-selected={selected}
              aria-controls={`lp-journey-panel-${step.id}`}
              tabIndex={selected ? 0 : -1}
              className={`lp-journey-tab${selected ? " is-active" : ""}`}
              onClick={() => selectStep(index)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              <span className="lp-journey-tab-top">
                <span className="lp-journey-step-num">{step.number}</span>
                <span className="lp-journey-tab-icon" aria-hidden="true">
                  <Icon size={16} />
                </span>
              </span>
              <span className="lp-journey-tab-title">{step.shortTitle}</span>
              <span className="lp-journey-tab-summary">{step.summary}</span>
            </button>
          );
        })}
      </div>

      <div className="lp-journey-stage">
        {steps.map((step, index) => {
          const selected = index === activeIndex;
          const captureView = fuocoCaptureViews[index]!;
          return (
            <div
              key={step.id}
              id={`lp-journey-panel-${step.id}`}
              role="tabpanel"
              aria-labelledby={`lp-journey-tab-${step.id}`}
              hidden={!selected}
              className={`lp-journey-panel${selected ? " is-active" : ""}`}
            >
              <div className="lp-journey-narrative">
                <div className="lp-journey-meta-row">
                  <span className="lp-journey-badge">
                    {isReal ? journey.realBadge : journey.illustrativeBadge}
                  </span>
                  <span className="lp-journey-counter">
                    {journey.stepOf(index + 1, steps.length)}
                  </span>
                </div>

                <h3>{getStepHeadline(index)}</h3>
                <p className="lp-journey-body">{getStepBody(index)}</p>

                {isReal && (
                  <div className="lp-journey-artifact">
                    {index === 0 && (
                      <>
                        <span className="lp-artifact-pill">
                          <Lock size={13} aria-hidden="true" />
                          {journey.fuocoArtifacts.importBadge}
                        </span>
                        <div className="lp-artifact-thumbs">
                          {fuocoThumbs.map((src, thumbIndex) => (
                            <div key={src} className="lp-artifact-thumb">
                              <img
                                src={src}
                                alt={journey.fuocoArtifacts.importThumbAlts[thumbIndex]!}
                                width={180}
                                height={100}
                                loading="lazy"
                                decoding="async"
                              />
                            </div>
                          ))}
                        </div>
                        <p className="lp-artifact-caption">{journey.fuocoArtifacts.importSummary}</p>
                      </>
                    )}

                    {index === 1 && (
                      <>
                        <ul className="lp-artifact-chips">
                          {journey.fuocoArtifacts.planChecks.map((check) => (
                            <li key={check}>
                              <Check size={13} aria-hidden="true" />
                              {check}
                            </li>
                          ))}
                        </ul>
                        <p className="lp-artifact-caption">{journey.fuocoArtifacts.planSummary}</p>
                      </>
                    )}

                    {index === 2 && (
                      <div className="lp-artifact-rule-diff">
                        <div className="lp-artifact-diff-before">
                          <span>{journey.fuocoArtifacts.ruleBeforeLabel}</span>
                          <p>{journey.fuocoArtifacts.ruleBeforeText}</p>
                        </div>
                        <div className="lp-artifact-diff-after">
                          <span>
                            <Check size={13} aria-hidden="true" />
                            {journey.fuocoArtifacts.ruleAfterLabel}
                          </span>
                          <p>{journey.fuocoArtifacts.ruleAfterText}</p>
                        </div>
                      </div>
                    )}

                    {index === 3 && (
                      <>
                        <ul className="lp-artifact-chips">
                          {journey.fuocoArtifacts.publishBadges.map((item) => (
                            <li key={item}>
                              <Check size={13} aria-hidden="true" />
                              {item}
                            </li>
                          ))}
                        </ul>
                        <p className="lp-artifact-caption">{journey.fuocoArtifacts.publishNote}</p>
                      </>
                    )}
                  </div>
                )}

                <div className="lp-journey-controls">
                  <button
                    type="button"
                    className="lp-journey-nav-btn"
                    onClick={() => selectStep(index - 1)}
                    aria-label={journey.prevStep}
                  >
                    <ArrowLeft size={16} aria-hidden="true" />
                    <span>{journey.prevStep}</span>
                  </button>
                  <button
                    type="button"
                    className="lp-journey-nav-btn lp-journey-nav-next"
                    onClick={() => selectStep(index + 1)}
                    aria-label={journey.nextStep}
                  >
                    <span>{journey.nextStep}</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="lp-journey-visual">
                {isReal ? (
                  <figure className="lp-studio-frame">
                    <div className="lp-studio-chrome" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <small>{step.captureCaption}</small>
                    </div>
                    <div className="lp-studio-screen">
                      <LaptopCapture view={captureView} alt={step.captureAlt} />
                    </div>
                  </figure>
                ) : (
                  <VerticalStageVisual stepIndex={index} vertical={vertical} locale={locale} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

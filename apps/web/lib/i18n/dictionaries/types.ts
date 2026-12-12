import type { LegalDocId } from "../routes";

export interface JourneyStepCopy {
  id: "import" | "plan" | "rule" | "publish";
  number: string;
  shortTitle: string;
  summary: string;
  headline: string;
  body: string;
  captureAlt: string;
  captureCaption: string;
}

export interface LegalDocumentCopy {
  navLabel: string;
  title: string;
  intro: string;
  sections: ReadonlyArray<readonly [string, string]>;
}

export interface PublicDictionary {
  meta: {
    siteName: string;
    ogLocale: string;
    alternateOgLocale: string;
    landingTitle: string;
    landingDescription: string;
    docsTitle: string;
    docsDescription: string;
    verticalTitleTemplate: (pluralLower: string) => string;
  };
  chrome: {
    skipLink: string;
    navAriaLabel: string;
    navHowItWorks: string;
    navBusinessPrompt: string;
    navExample: string;
    loginCta: string;
    langSwitchAriaLabel: string;
    langNames: {
      es: string;
      en: string;
    };
    langShort: {
      es: string;
      en: string;
    };
    langBanner: {
      regionAriaLabel: string;
      prompt: string;
      cta: string;
      dismissAriaLabel: string;
    };
    footerTagline: string;
    footerColumns: {
      product: string;
      forBusinesses: string;
      resources: string;
      legal: string;
    };
    footerLinks: {
      howItWorks: string;
      exampleFuoco: string;
      createAccount: string;
      signIn: string;
      docs: string;
      github: string;
    };
    footerCredit: string;
  };
  landing: {
    heroTitleLead: string;
    heroTitleAccent: string;
    heroSubtitle: string;
    heroPrimaryCta: string;
    heroSecondaryMock: string;
    heroSecondaryLive: string;
    heroStudioAlt: string;
    calloutPreviewTitle: string;
    calloutPreviewSubtitle: string;
    calloutFinalTitle: string;
    calloutFinalSubtitle: string;
    craftSealText: string;
    exampleBadge: string;
    exampleBusinessName: string;
    indexReelType: string;
    reelVideoAriaLabel: string;
    reelPlayAriaLabel: string;
    workflowTitleLead: string;
    workflowTitleAccent: string;
    workflowSubtitle: string;
    storyTitleLead: string;
    storyTitleAccent: string;
    storySubtitle: string;
    ovenButtonLabel: string;
    ovenQuote: string;
    ovenQuoteCaption: string;
    revision1Alt: string;
    revision1Caption: string;
    revision2Alt: string;
    revision2Caption: string;
    learnedRuleTitle: string;
    learnedRuleBody: string;
    accessTitleLead: string;
    accessTitleAccent: string;
    accessSubtitle: string;
    accessItems: {
      repo: { title: string; body: string; cta: string };
      web: { title: string; body: string; cta: string };
      panel: { title: string; body: string; cta: string };
    };
    closeTitleLead: string;
    closeTitleAccent: string;
    closeCta: string;
  };
  journey: {
    tablistAriaLabel: string;
    realBadge: string;
    illustrativeBadge: string;
    prevStep: string;
    nextStep: string;
    stepOf: (current: number, total: number) => string;
    fuocoSteps: readonly [JourneyStepCopy, JourneyStepCopy, JourneyStepCopy, JourneyStepCopy];
    fuocoArtifacts: {
      importBadge: string;
      importSummary: string;
      importThumbAlts: readonly [string, string, string];
      planChecks: readonly [string, string, string];
      planSummary: string;
      ruleBeforeLabel: string;
      ruleBeforeText: string;
      ruleAfterLabel: string;
      ruleAfterText: string;
      publishBadges: readonly [string, string, string];
      publishNote: string;
    };
    verticalStepTemplates: {
      importHeading: string;
      importReadOnlyTag: string;
      importShotCountLabel: string;
      planHeading: string;
      planQaTags: readonly [string, string, string];
      ruleHeading: string;
      ruleNoteLabel: string;
      ruleSavedLabel: string;
      publishHeading: string;
      publishChecklist: readonly [string, string, string];
      publishFootnote: string;
    };
  };
  verticalPage: {
    primaryCta: string;
    secondaryCta: string;
    realFeatureAlt: string;
    realFeatureCaption: string;
    illustrativeCaption: string;
    storyTitleLead: string;
    storyTitleAccent: string;
    realStorySubtitle: string;
    illustrativeStorySubtitle: string;
    columnProblems: string;
    columnReels: string;
    columnRules: string;
    workflowTitleLead: string;
    workflowTitleAccent: string;
    workflowSubtitle: string;
    closeTitleLead: string;
    closeTitleAccent: string;
    closeCta: string;
    ogAlt: string;
    ogTagline: string;
  };
  docs: {
    title: string;
    lead: string;
    sections: {
      prepare: { title: string; body: string };
      review: { title: string; body: string };
      approve: { title: string; bodyBeforeLink: string; linkText: string; bodyAfterLink: string };
      repo: { title: string; bodyBeforeLink: string; linkText: string; bodyAfterLink: string };
    };
  };
  legal: {
    lastUpdatedPrefix: string;
    updatedDateLabel: string;
    controllerHeading: string;
    controllerLabel: string;
    addressLabel: string;
    emailLabel: string;
    fallbackController: string;
    fallbackAddress: string;
    fallbackContact: string;
    fallbackRegion: string;
    crossLinkPrefix: string;
    crossLinkPrivacy: string;
    crossLinkAnd: string;
    crossLinkCookies: string;
    crossLinkSuffix: string;
    documents: (storageRegion: string) => Record<LegalDocId, LegalDocumentCopy>;
  };
}

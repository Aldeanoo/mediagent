"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, Info, RotateCw, Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { isMockMode } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { ONBOARDING_SCREENS } from "./options";
import {
  applyResearch,
  buildCreateBusinessFromFlow,
  classifyLink,
  emptyFlowDraft,
  hasAnswers,
  LINK_REQUEST_SOCIAL,
  NO_SUGGESTIONS,
  type FlowSuggestions,
  type OnboardingFlowDraft,
  type OnboardingResearchRequest,
} from "./research-types";
import { CandidatePicker, ResearchProgress } from "./research-ui";
import { AudienceStep } from "./steps/audience";
import { BusinessStep } from "./steps/business";
import { OfferingStep } from "./steps/offering";
import { SocialCameraStep, neverRuleLength } from "./steps/social-camera";
import type { StepErrors } from "./steps/types";
import { useOnboardingResearch } from "./use-onboarding-research";
import { NEVER_RULE_MAX_LENGTH } from "./options";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";

const AUTH_NOT_CONFIGURED = "Supabase Auth todavía no está configurado.";

type AiStatus = "ai" | "failed" | "skipped";

/** Four screens, nine questions: the research runs on the way from screen 1 to 2. */
export function OnboardingFlow() {
  const router = useRouter();
  const mock = isMockMode();
  const nameRef = React.useRef<HTMLInputElement | null>(null);
  const headingRef = React.useRef<HTMLHeadingElement | null>(null);
  const submittingRef = React.useRef(false);
  /** Draft fields the owner edited by hand: a research never overwrites them. */
  const touched = React.useRef(new Set<string>());
  const [sessionReady, setSessionReady] = React.useState(false);
  const authReady = mock || sessionReady;
  const [authAttempt, bumpAuthAttempt] = React.useReducer((count: number) => count + 1, 0);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const retryAuth = () => {
    setAuthError(null);
    bumpAuthAttempt();
  };

  const [screen, setScreen] = React.useState(0);
  const [draft, setDraft] = React.useState<OnboardingFlowDraft>(emptyFlowDraft);
  const [link, setLink] = React.useState("");
  const [suggestions, setSuggestions] = React.useState<FlowSuggestions>(NO_SUGGESTIONS);
  /** What the last research ran on, to tell the owner when name, city or link changed since. */
  const [researchedKey, setResearchedKey] = React.useState<string | null>(null);
  const [aiStatus, setAiStatus] = React.useState<AiStatus>("skipped");
  const [errors, setErrors] = React.useState<StepErrors>({});
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const research = useOnboardingResearch();
  const { state: researchState } = research;

  React.useEffect(() => {
    if (mock) return;
    let mounted = true;
    // Everything runs in a promise callback: the check is asynchronous anyway.
    void Promise.resolve()
      .then(async () => {
        const client = getSupabaseBrowserClient();
        if (!client) throw new Error(AUTH_NOT_CONFIGURED);
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        if (!mounted) return;
        if (!data.session?.access_token) {
          router.replace("/auth/login?next=/onboarding");
          return;
        }
        setSessionReady(true);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        setAuthError(err instanceof Error && err.message === AUTH_NOT_CONFIGURED ? AUTH_NOT_CONFIGURED : "No se pudo comprobar tu sesión. Vuelve a intentarlo.");
      });
    return () => {
      mounted = false;
    };
  }, [authAttempt, mock, router]);

  // Move focus to the new screen's heading so keyboard and screen-reader users land on it.
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [screen]);

  const update = (patch: Partial<OnboardingFlowDraft>) => {
    for (const key of Object.keys(patch)) touched.current.add(key);
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors({});
    setSubmitError(null);
  };

  // The link pasted on screen 1 is also the owner's profile, whatever the research finds.
  const withLink = (base: OnboardingFlowDraft): OnboardingFlowDraft => {
    const classified = classifyLink(link);
    if (!classified) return base;
    const socialKey = LINK_REQUEST_SOCIAL[classified.key];
    return { ...base, socials: { ...base.socials, [socialKey]: base.socials[socialKey] || classified.url } };
  };

  const finishResearch = (result: Parameters<typeof applyResearch>[1]) => {
    const applied = applyResearch(withLink(draft), result, touched.current);
    setDraft(applied.draft);
    setSuggestions(applied.suggestions);
    setAiStatus("ai");
    setScreen(1);
  };

  const buildRequest = (extra: Partial<OnboardingResearchRequest> = {}): OnboardingResearchRequest => {
    const classified = classifyLink(link);
    return {
      description: draft.name.trim(),
      city: draft.city.trim() || undefined,
      ...(classified ? { [classified.key]: classified.url } : {}),
      ...extra,
    };
  };

  const inputKey = () => JSON.stringify([draft.name.trim(), draft.city.trim(), link.trim()]);

  // A finished research moves the flow on exactly once; failures wait for the owner's choice.
  // Nothing here may reject: an unusable result ends in the same failure state as a network error.
  const startResearch = async (extra: Partial<OnboardingResearchRequest> = {}) => {
    setResearchedKey(inputKey());
    try {
      const result = await research.run(buildRequest(extra));
      if (result) finishResearch(result);
    } catch {
      research.fail({
        code: "unusable_result",
        message: "La investigación devolvió datos que no se pueden usar. Reintenta o escribe los datos a mano.",
      });
    }
  };

  const writeByHand = () => {
    research.reset();
    setDraft(withLink);
    setSuggestions(NO_SUGGESTIONS);
    setAiStatus("failed");
    setScreen(1);
  };

  const skipResearch = () => {
    const found = validate(0);
    setErrors(found);
    if (found.name) {
      nameRef.current?.focus();
      return;
    }
    research.reset();
    setDraft(withLink);
    setSuggestions(NO_SUGGESTIONS);
    setAiStatus("skipped");
    setScreen(1);
  };

  // An earlier research or any answer: going forward must keep it.
  const hasPriorWork = aiStatus === "ai" || hasAnswers(draft);

  const validate = (index: number): StepErrors => {
    const found: StepErrors = {};
    if (index === 0 && draft.name.trim().length < 2) found.name = "Escribe el nombre de tu negocio (al menos 2 caracteres).";
    if (index === 2 && (draft.goals.length < 1 || draft.goals.length > 3)) found.goals = "Elige entre 1 y 3 objetivos.";
    if (index === 3) {
      if (draft.dialogueLed === null) found.camera = "Indica si alguien habla a cámara en tus vídeos.";
      if (neverRuleLength(draft.never) > NEVER_RULE_MAX_LENGTH) {
        found.never = `Lo que no quieres ver supera los ${NEVER_RULE_MAX_LENGTH} caracteres. Quita alguno.`;
      }
    }
    return found;
  };

  const goNext = () => {
    const found = validate(screen);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      if (found.name) nameRef.current?.focus();
      return;
    }
    if (screen === 0) {
      // Coming back and pressing "Continuar" never researches again over the owner's answers:
      // that takes the explicit "Volver a investigar".
      if (!hasPriorWork) void startResearch();
      else setScreen(1);
      return;
    }
    setScreen((index) => Math.min(ONBOARDING_SCREENS.length - 1, index + 1));
  };

  const reresearch = () => {
    const found = validate(0);
    setErrors(found);
    if (found.name) {
      nameRef.current?.focus();
      return;
    }
    void startResearch();
  };

  const goBack = () => {
    setErrors({});
    setScreen((index) => Math.max(0, index - 1));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!authReady || submittingRef.current) return;
    if (screen < ONBOARDING_SCREENS.length - 1) {
      goNext();
      return;
    }
    const found = validate(screen);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const built = buildCreateBusinessFromFlow(draft, mock);
    if ("error" in built) {
      setSubmitError(built.error);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await api.createBusiness(built.payload);
      try {
        window.localStorage.setItem("mos_active_business_id", created.business.id);
      } catch {
        // The business exists even when browser storage is disabled.
      }
      router.push("/app");
      router.refresh();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "No se pudo crear el negocio.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-5 text-foreground">
        {authError ? (
          <Card className="w-full max-w-sm">
            <CardContent className="flex flex-col gap-4">
              <Alert variant="destructive" role="alert">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>{authError}</AlertDescription>
              </Alert>
              <Button type="button" variant="outline" className="w-full" onClick={retryAuth}>
                Reintentar
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div role="status" className="flex items-center gap-2.5 text-sm text-muted-foreground">
            <Spinner className="text-primary" aria-hidden="true" />
            <span>Comprobando sesión…</span>
          </div>
        )}
      </div>
    );
  }

  const current = ONBOARDING_SCREENS[screen]!;
  const researching = screen === 0 && researchState.phase === "researching";
  const homonyms = screen === 0 && researchState.phase === "disambiguation" && researchState.result;
  const failed = screen === 0 && researchState.phase === "failed" && researchState.error;
  const isLast = screen === ONBOARDING_SCREENS.length - 1;

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Saltar al contenido principal
      </a>
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/app" translate="no" className="flex items-center gap-2.5 font-serif text-lg font-semibold tracking-tight text-foreground">
            <span className="flex size-7 items-center justify-center rounded-sm bg-primary text-sm font-semibold text-primary-foreground">M</span>
            <span>Marketing OS</span>
          </Link>
          <div className="flex items-center gap-2.5">
            {mock ? (
              <Badge variant="accent" className="hidden sm:inline-flex">
                Datos de demostración
              </Badge>
            ) : null}
            <Button variant="ghost" size="sm" asChild>
              <Link href="/app">Ir al panel</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-7 px-5 py-8 outline-none sm:px-8 sm:py-12">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="type-page-title text-foreground">Configura tu negocio</h1>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              Paso {screen + 1} de {ONBOARDING_SCREENS.length}
            </span>
          </div>
          <p className="max-w-[62ch] text-sm leading-relaxed text-muted-foreground">
            Nueve preguntas y listo. Lo demás (contacto, logo, subtítulos…) lo completas después en Configuración → Completa tu perfil.
          </p>
          <Progress value={((screen + 1) / ONBOARDING_SCREENS.length) * 100} aria-label={`Paso ${screen + 1} de ${ONBOARDING_SCREENS.length}`} />
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <Card className="gap-6">
            <CardHeader className="border-b border-border pb-5">
              <CardTitle as="h2" ref={headingRef} tabIndex={-1} className="text-xl outline-none">
                {current.title}
              </CardTitle>
              <CardDescription>{current.summary}</CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-5">
              {screen >= 1 && aiStatus !== "ai" ? (
                <Alert role="status">
                  <Info aria-hidden="true" />
                  <AlertTitle>Sin sugerencias de IA</AlertTitle>
                  <AlertDescription>
                    {aiStatus === "failed"
                      ? "La investigación no respondió: elige entre las opciones o escribe las tuyas."
                      : "Saltaste la investigación: elige entre las opciones o escribe las tuyas."}
                  </AlertDescription>
                </Alert>
              ) : null}
              {screen >= 1 && aiStatus === "ai" ? (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                  Las fichas con este icono las sugiere la IA a partir de tu negocio. La IA puede equivocarse: cámbialas si hace falta.
                </p>
              ) : null}

              {researching ? (
                <ResearchProgress progress={researchState.progress} sources={researchState.sources} onCancel={research.cancel} />
              ) : homonyms ? (
                <CandidatePicker
                  candidates={researchState.result!.candidates}
                  onBack={research.reset}
                  onNone={() => startResearch({ skipDisambiguation: true })}
                  onPick={(candidate) =>
                    startResearch({
                      city: candidate.city || draft.city.trim() || undefined,
                      selectedCandidate: {
                        name: candidate.name,
                        city: candidate.city,
                        address: candidate.address,
                        sector: candidate.sector,
                        url: candidate.url,
                        snippet: candidate.snippet,
                      },
                    })
                  }
                />
              ) : (
                <>
                  {failed ? (
                    <Alert variant="destructive" role="alert">
                      <AlertCircle aria-hidden="true" />
                      <AlertTitle>No pudimos investigar tu negocio</AlertTitle>
                      <AlertDescription>
                        <p>{researchState.error!.message}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => startResearch()}>
                            <RotateCw data-icon="inline-start" aria-hidden="true" />
                            Reintentar
                          </Button>
                          <Button type="button" size="sm" onClick={writeByHand}>
                            Escribir a mano
                          </Button>
                          {mock ? (
                            <Button type="button" size="sm" variant="ghost" onClick={() => startResearch({ demo: true })}>
                              Probar ejemplo «La Fonda de Mario»
                            </Button>
                          ) : null}
                        </div>
                      </AlertDescription>
                    </Alert>
                  ) : null}
                  {screen === 0 ? (
                    <>
                      <BusinessStep draft={draft} update={update} suggestions={suggestions} errors={errors} nameRef={nameRef} link={link} onLinkChange={setLink} />
                      {hasPriorWork ? (
                        <div className="flex flex-col items-start gap-2 rounded-md border border-border bg-muted/40 p-3 text-sm">
                          <p className="text-muted-foreground">
                            {researchedKey !== null && researchedKey !== inputKey()
                              ? "Cambiaste el nombre, la ciudad o el enlace. «Continuar» conserva tus respuestas; para actualizar las sugerencias, investiga de nuevo."
                              : "«Continuar» conserva tus respuestas. Si quieres sugerencias nuevas, investiga de nuevo: solo se rellenan los campos que no hayas tocado."}
                          </p>
                          <Button type="button" size="sm" variant="outline" onClick={reresearch}>
                            <RotateCw data-icon="inline-start" aria-hidden="true" />
                            Volver a investigar
                          </Button>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                  {screen === 1 ? <OfferingStep draft={draft} update={update} suggestions={suggestions} errors={errors} /> : null}
                  {screen === 2 ? <AudienceStep draft={draft} update={update} suggestions={suggestions} errors={errors} /> : null}
                  {screen === 3 ? <SocialCameraStep draft={draft} update={update} suggestions={suggestions} errors={errors} /> : null}
                </>
              )}

              {submitError ? (
                <Alert variant="destructive" role="alert">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              ) : null}
            </CardContent>

            {researching || homonyms ? null : (
              <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                <div className="flex items-center gap-2">
                  {screen > 0 ? (
                    <Button type="button" variant="ghost" onClick={goBack}>
                      <ArrowLeft data-icon="inline-start" aria-hidden="true" />
                      Atrás
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" onClick={skipResearch}>
                      Saltar la investigación
                    </Button>
                  )}
                </div>
                {isLast ? (
                  <Button type="submit" disabled={submitting}>
                    {submitting ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
                    Crear negocio
                  </Button>
                ) : (
                  <Button type="submit">
                    {screen === 0 ? "Continuar" : "Siguiente"}
                    <ArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                )}
              </CardFooter>
            )}
          </Card>
        </form>
      </main>
    </div>
  );
}

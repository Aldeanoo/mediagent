/* eslint-disable @next/next/no-img-element -- Local SVG provider marks are served directly. */
import { ChevronDown, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { OAuthOption } from "./providers";

function providerGridClass(count: number): string {
  if (count === 1) return "auth-provider-grid auth-provider-grid-single";
  if (count === 3 || count >= 5) return "auth-provider-grid auth-provider-grid-three";
  return "auth-provider-grid";
}

export function OAuthOptions({
  options,
  upcoming = [],
  busy,
  onSelect,
}: {
  options: OAuthOption[];
  upcoming?: OAuthOption[];
  busy: boolean;
  onSelect: (provider: OAuthOption) => void;
}) {
  if (options.length === 0 && upcoming.length === 0) return null;

  const featured = options.filter((option) => option.featured);
  const nonFeatured = options.filter((option) => !option.featured);
  const primaryActive = featured.length > 0 ? featured : nonFeatured;
  const secondaryActive = featured.length > 0 ? nonFeatured : [];
  const hasMore = secondaryActive.length > 0 || upcoming.length > 0;

  function activeButton(option: OAuthOption) {
    return (
      <Button
        key={option.id}
        className="auth-provider"
        type="button"
        variant="outline"
        aria-label={`Continuar con ${option.name}`}
        disabled={busy}
        onClick={() => onSelect(option)}
      >
        {option.id.startsWith("custom:") ? (
          <KeyRound size={16} aria-hidden="true" />
        ) : (
          <img alt="" width={16} height={16} src={`/auth/providers/${option.icon ?? option.id}.svg`} />
        )}
        <span>{option.name}</span>
      </Button>
    );
  }

  function upcomingItem(option: OAuthOption) {
    const hasNote = Boolean(option.note);
    return (
      <button
        key={option.id}
        type="button"
        disabled
        aria-disabled="true"
        className={`auth-provider auth-provider-upcoming${hasNote ? " auth-provider-wide" : ""}`}
      >
        <span className="auth-provider-main">
          <img alt="" width={18} height={18} src={`/auth/providers/${option.icon ?? option.id}.svg`} />
          <span className="auth-provider-name">{option.name}</span>
        </span>
        <span className="auth-provider-meta">
          <span className="auth-upcoming-badge">Próximamente</span>
          {option.note ? <span className="auth-provider-note">{option.note}</span> : null}
        </span>
      </button>
    );
  }

  return (
    <div className="auth-social" data-testid="auth-oauth-section">
      {primaryActive.length > 0 && (
        <div className={providerGridClass(primaryActive.length)}>
          {primaryActive.map(activeButton)}
        </div>
      )}
      {hasMore && (
        <details className="auth-more">
          <summary>
            <span>Más opciones</span>
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          {secondaryActive.length > 0 && (
            <div className={providerGridClass(secondaryActive.length)}>
              {secondaryActive.map(activeButton)}
            </div>
          )}
          {upcoming.length > 0 && (
            <div className="auth-upcoming-group">
              <p className="auth-upcoming-heading">
                Requieren configuración externa · Próximamente
              </p>
              <div className="auth-provider-grid">{upcoming.map(upcomingItem)}</div>
            </div>
          )}
        </details>
      )}
    </div>
  );
}

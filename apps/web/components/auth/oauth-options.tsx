/* eslint-disable @next/next/no-img-element -- Local SVG provider marks are served directly. */
import { ChevronDown, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { OAuthOption } from "./providers";

export function OAuthOptions({ options, busy, onSelect }: {
  options: OAuthOption[];
  busy: boolean;
  onSelect: (provider: OAuthOption) => void;
}) {
  if (options.length === 0) return null;
  const featured = options.filter((option) => option.featured);
  const more = options.filter((option) => !option.featured);

  function button(option: OAuthOption) {
    return (
      <Button key={option.id} className="auth-provider" type="button" variant="outline" aria-label={`Continuar con ${option.name}`} disabled={busy} onClick={() => onSelect(option)}>
        {option.id.startsWith("custom:") ? <KeyRound size={17} aria-hidden="true" /> : (
          <img alt="" width={18} height={18} src={`/auth/providers/${option.icon ?? option.id}.svg`} />
        )}
        {option.name}
      </Button>
    );
  }
  return (
    <div className="auth-social">
      {featured.length > 0 && <div className="auth-provider-grid">{featured.map(button)}</div>}
      {more.length > 0 && (
        <details className="auth-more">
          <summary>Más opciones <ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="auth-provider-grid">{more.map(button)}</div>
        </details>
      )}
    </div>
  );
}

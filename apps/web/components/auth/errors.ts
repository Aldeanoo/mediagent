import { formatAuthError } from "@/lib/supabase/auth-errors";

type AuthLikeError = {
  message?: string;
  code?: string;
  name?: string;
};

export function translateAuthError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof error === "object" && error !== null && "message" in error && typeof (error as AuthLikeError).message === "string"
          ? (error as AuthLikeError).message!
          : "";
  const code =
    typeof error === "object" && error !== null && "code" in error && typeof (error as AuthLikeError).code === "string"
      ? (error as AuthLikeError).code!
      : "";
  const name =
    error instanceof Error
      ? error.name
      : typeof error === "object" && error !== null && "name" in error && typeof (error as AuthLikeError).name === "string"
        ? (error as AuthLikeError).name!
        : "";

  const known = message ? formatAuthError(message) : "";
  if (known && known !== message) return known;

  const combined = `${code} ${name} ${message}`.trim().toLowerCase();

  // Passkey / WebAuthn errors
  if (
    combined.includes("does not support webauthn") ||
    combined.includes("webauthn is not supported") ||
    combined.includes("notsupportederror")
  ) {
    return "Este navegador no admite acceso con passkey (WebAuthn). Usa otro método.";
  }
  if (
    combined.includes("webauthn_challenge_expired") ||
    combined.includes("challenge_expired") ||
    /challenge.*expired/i.test(combined)
  ) {
    return "La solicitud de passkey ha caducado. Vuelve a intentarlo.";
  }
  if (
    combined.includes("error_ceremony_aborted") ||
    combined.includes("notallowederror") ||
    combined.includes("aborterror") ||
    combined.includes("timed out or was not allowed") ||
    combined.includes("ceremony was cancelled") ||
    combined.includes("ceremony was sent an abort")
  ) {
    return "Cancelaste la verificación de passkey o se agotó el tiempo. Puedes intentarlo de nuevo.";
  }
  if (
    /passkey.*(disabled|not enabled|not found|unsupported)/i.test(combined) ||
    combined.includes("passkeys_disabled") ||
    combined.includes("webauthn_disabled")
  ) {
    return "El acceso con passkey todavía no está activado en este proyecto. Usa otro método.";
  }
  if (combined.includes("credential not found") || combined.includes("no passkey")) {
    return "No se encontró ninguna passkey registrada para este dispositivo. Entra con otro método.";
  }

  // Anonymous / Guest errors
  if (combined.includes("anonymous_provider_disabled") || /anonymous.*(disabled|not enabled)/i.test(combined)) {
    return "El acceso como invitado no está activado en este proyecto. Usa otro método.";
  }

  // Web3 wallet errors
  if (combined.includes("web3_provider_disabled") || /(web3|ethereum|solana).*(disabled|not enabled)/i.test(combined)) {
    return "El acceso con cartera Web3 no está activado en este proyecto. Usa otro método.";
  }
  if (combined.includes("user rejected") || combined.includes("rejected the request") || combined.includes("4001")) {
    return "Rechazaste la firma en tu cartera. Puedes intentarlo de nuevo.";
  }
  if (combined.includes("no ethereum") || combined.includes("no solana") || combined.includes("wallet not found")) {
    return "No se detectó ninguna cartera compatible instalada en este navegador.";
  }

  // Email OTP / Magic link errors
  if (combined.includes("otp_disabled")) {
    return "El acceso con código o enlace por correo está deshabilitado en este proyecto.";
  }
  if (/otp_expired|token has expired|invalid.*(otp|token|code)|expired/i.test(combined)) {
    return "El código o enlace ha caducado o no es válido. Solicita uno nuevo.";
  }
  if (/signups? not allowed|email.*(not found|not allowed)|user not found/i.test(combined)) {
    return "No encontramos una cuenta con ese correo. Crea una cuenta o comprueba la dirección.";
  }

  // OAuth & general errors
  if (combined.includes("captcha")) {
    return "Completa la verificación de seguridad antes de continuar.";
  }
  if (/provider.*(disabled|not enabled|unsupported)/i.test(combined)) {
    return "Este proveedor no está disponible. Prueba otro método de acceso.";
  }

  return "No se pudo completar el acceso. Inténtalo de nuevo.";
}

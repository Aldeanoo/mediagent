export function formatAuthError(message: string): string {
  const normalized = message.trim().toLowerCase();

  if (normalized.includes("invalid login credentials")) {
    return "Correo electrónico o contraseña incorrectos.";
  }
  if (normalized.includes("email not confirmed")) {
    return "Tu correo todavía no está confirmado. Revisa tu bandeja de entrada antes de iniciar sesión.";
  }
  if (normalized.includes("user already registered") || normalized.includes("already been registered")) {
    return "Ya existe una cuenta registrada con este correo electrónico.";
  }
  if (normalized.includes("password should be at least")) {
    return "La contraseña debe tener al menos 6 caracteres.";
  }
  if (normalized.includes("unable to validate email address") || normalized.includes("invalid email")) {
    return "Introduce una dirección de correo electrónico válida.";
  }
  if (normalized.includes("rate limit") || normalized.includes("too many requests")) {
    return "Has hecho demasiados intentos seguidos. Espera un momento antes de volver a probar.";
  }
  if (normalized.includes("signup is disabled")) {
    return "El registro de nuevas cuentas está deshabilitado en este proyecto.";
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return "No se pudo conectar con Supabase Auth. Comprueba tu conexión e inténtalo de nuevo.";
  }
  return message;
}

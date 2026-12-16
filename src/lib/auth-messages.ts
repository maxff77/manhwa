/** Mensajes del producto para los códigos de Better Auth (#27, #28, #71). */
export function mensaje(code: string | undefined): string {
  switch (code) {
    case "USERNAME_IS_ALREADY_TAKEN":
      return "Ese nombre de usuario ya está en uso.";
    case "USERNAME_IS_IMMUTABLE":
      return "El nombre de usuario no se puede cambiar una vez elegido.";
    case "INVALID_USERNAME":
      return "Nombre de usuario no válido: 3–20 caracteres, empieza por letra, sin palabras reservadas.";
    case "USERNAME_TOO_SHORT":
    case "USERNAME_TOO_LONG":
      return "El nombre de usuario mide entre 3 y 20 caracteres.";
    case "INVALID_PASSWORD":
      return "Contraseña incorrecta.";
    case "SESSION_EXPIRED":
      return "Tu sesión es demasiado antigua para borrar la cuenta. Vuelve a entrar e inténtalo de nuevo.";
    case "CREDENTIAL_ACCOUNT_NOT_FOUND":
      return "Esta cuenta no tiene contraseña; entra de nuevo para confirmar que eres tú.";
    default:
      if (code?.startsWith("TOO_MANY")) return "Demasiados intentos. Espera un minuto.";
      return "No se pudo completar. Inténtalo de nuevo.";
  }
}

/** El rate limit responde 429 sin código de dominio. */
export function codeOf(error: { code?: string; status: number }): string | undefined {
  return error.code ?? (error.status === 429 ? "TOO_MANY" : undefined);
}

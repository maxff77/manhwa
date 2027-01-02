/**
 * Invitación a instalar la PWA: solo en móvil y sin obligar. Aparece al terminar
 * un Capítulo (si se cierra, vuelve a la semana), al descargar y desde Ajustes.
 */
import { iosWithoutInstall } from "@/lib/push-client";
import { track } from "@/lib/track";

export type InstallReason = "chapter" | "download" | "settings";
export type InstallPlatform = "android" | "ios" | "in-app";

interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface Invite {
  open: boolean;
  reason: InstallReason;
  platform: InstallPlatform;
  /** Solo en `download`: lo que la persona quería hacer. */
  proceed?: () => void;
}

const SNOOZE_KEY = "suki:instalar:hasta";
const INSTALLED_KEY = "suki:instalar:hecho";
const WEEK = 7 * 24 * 60 * 60 * 1000;

let promptEvent: InstallPromptEvent | null = null;
let invite: Invite | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

// localStorage lanza en algunos modos privados: invitar de más es el fallo aceptable.
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
};

// A nivel de módulo: Chrome puede lanzar el evento antes del primer efecto.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    promptEvent = event as InstallPromptEvent;
    // Si Chrome vuelve a ofrecerla es que ya no está instalada.
    write(INSTALLED_KEY, null);
    emit();
  });
  window.addEventListener("appinstalled", () => {
    promptEvent = null;
    write(INSTALLED_KEY, "1");
    track("app-instalada");
    if (invite) invite = { ...invite, open: false };
    emit();
  });
}

/** `null`: escritorio, o ya instalada. */
export function installPlatform(): InstallPlatform | null {
  const ua = navigator.userAgent;
  const ios = iosWithoutInstall();
  const android = /Android/.test(ua) && !window.matchMedia("(display-mode: standalone)").matches;
  if ((!ios && !android) || read(INSTALLED_KEY)) return null;
  if (/FBAN|FBAV|Instagram|TikTok|musical_ly|BytedanceWebview|Line\/|; wv\)/.test(ua)) return "in-app";
  return ios ? "ios" : "android";
}

/** Abre la invitación si toca; si no, ejecuta `proceed` sin más. */
export function offerInstall(reason: InstallReason, proceed?: () => void) {
  const platform = installPlatform();
  const snoozed = reason === "chapter" && Date.now() < Number(read(SNOOZE_KEY));
  if (!platform || snoozed) return proceed?.();
  invite = { open: true, reason, platform, proceed };
  emit();
}

export function closeInvite() {
  if (!invite?.open) return;
  write(SNOOZE_KEY, String(Date.now() + WEEK));
  invite = { ...invite, open: false };
  emit();
}

/** Abre el diálogo del navegador; `false` si no se llegó a instalar. */
export async function promptInstall(): Promise<boolean> {
  const event = promptEvent;
  if (!event) return false;
  // El evento solo sirve una vez.
  promptEvent = null;
  const { outcome } = await event.prompt();
  emit();
  return outcome === "accepted";
}

export const subscribeInstall = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const getInvite = () => invite;
export const canPrompt = () => promptEvent !== null;

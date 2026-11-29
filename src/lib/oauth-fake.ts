import type { BetterAuthPlugin } from "better-auth";
import { genericOAuth, type GenericOAuthConfig } from "better-auth/plugins";

/**
 * Proveedor OAuth falso para el arnés (#27), activado con `OAUTH_PROVIDER=fake`.
 * Registra `google` y `discord` con el plugin genericOAuth: los callbacks pasan
 * por el camino real de Better Auth (estado, PKCE, canje de código) contra un
 * proveedor local servido por la propia app. El perfil que devuelve lo fija
 * cada test por `/api/test/oauth`; sin fijar, responde email verificado.
 *
 * ponytail: un solo perfil en memoria compartido por proveedor; los tests
 * corren en serie (workers: 1). Perfil por code si algún día hay paralelismo.
 */
export interface FakeOAuthProfile {
  provider: "google" | "discord";
  sub: string;
  email: string | null;
  emailVerified: boolean;
  name?: string;
}

/** Último perfil fijado por proveedor; vive en el proceso de la app. */
export const fakeProfiles = new Map<string, FakeOAuthProfile>();

const DEFAULT_PROFILE: Omit<FakeOAuthProfile, "provider" | "sub"> = {
  email: "oauth@example.com",
  emailVerified: true,
  name: "Lectora OAuth",
};

function profileFor(provider: "google" | "discord", code: string): FakeOAuthProfile {
  return (
    fakeProfiles.get(provider) ?? {
      provider,
      sub: `${provider}-${code}`,
      ...DEFAULT_PROFILE,
    }
  );
}

/** El arnés corre con `OAUTH_PROVIDER=fake`; fuera de él mandan los proveedores reales. */
export const fakeOAuthEnabled = process.env.OAUTH_PROVIDER === "fake";

/** Config de un proveedor falso apuntando a las rutas locales del arnés. */
function fakeConfig(baseURL: string, provider: "google" | "discord"): GenericOAuthConfig {
  return {
    providerId: provider,
    clientId: "fake-client",
    clientSecret: "fake-secret",
    authorizationUrl: `${baseURL}/api/test/oauth/authorize`,
    getToken: async ({ code }) => ({
      accessToken: `fake-token-${code}`,
      tokenType: "Bearer",
      scopes: provider === "google" ? ["openid", "email", "profile"] : ["identify", "email"],
    }),
    getUserInfo: async (tokens) => {
      const code = String(tokens.accessToken ?? "").replace("fake-token-", "");
      const profile = profileFor(provider, code);
      return {
        id: profile.sub,
        sub: profile.sub,
        email: profile.email,
        emailVerified: profile.emailVerified,
        name: profile.name ?? "",
      };
    },
    accountSubject: ({ profile }) => String(profile.sub ?? profile.id ?? ""),
  };
}

/**
 * Plugin con los dos proveedores falsos. Se antepone a los built-in: Better
 * Auth resuelve el primero que coincide por id, así que en el arnés el falso
 * gana aunque existan credenciales reales en el entorno. Con `null` la config
 * va vacía y no registra nada.
 *
 * El plugin siempre ocupa su lugar en la tupla `plugins` de auth.ts: un spread
 * condicional la ensancha a array y TypeScript pierde los campos que aporta el
 * plugin username (`session.user.username`).
 */
export function fakeOAuthPlugin(baseURL: string | null): BetterAuthPlugin {
  return genericOAuth({
    config: baseURL
      ? [fakeConfig(baseURL, "google"), fakeConfig(baseURL, "discord")]
      : [],
  });
}

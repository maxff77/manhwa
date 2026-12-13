import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { username } from "better-auth/plugins";
import { hash, verify } from "@node-rs/argon2";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { prisma } from "@/lib/db";
import { getEmailSender, renderVerificationEmail, renderResetEmail } from "@/lib/email";
import { fakeOAuthPlugin, fakeOAuthEnabled } from "@/lib/oauth-fake";

/**
 * Palabras reservadas que no pueden usarse como username (#26).
 * El validador se ejecuta antes de la normalización a minúsculas.
 */
const RESERVED_USERNAMES = new Set([
  "admin",
  "administrador",
  "moderador",
  "mod",
  "soporte",
  "staff",
  "sistema",
  "manhwa",
  "usuario",
  "eliminado",
]);

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql", transaction: true }),
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return;
      const body = ctx.body as Record<string, unknown>;
      // El username es obligatorio en el registro email+contraseña (#26);
      // el plugin lo deja opcional para el alta por OAuth.
      if (typeof body.username !== "string" || body.username.length === 0) {
        throw new APIError("BAD_REQUEST", {
          code: "USERNAME_REQUIRED",
          message: "El username es obligatorio",
        });
      }
      // El plugin responde 400 USERNAME_IS_ALREADY_TAKEN; el ticket #26 pide
      // 409. La unicidad se comprueba aquí, antes de que llegue al plugin.
      const taken = await prisma.user.findUnique({
        where: { username: body.username.toLowerCase() },
        select: { id: true },
      });
      if (taken) {
        throw new APIError("CONFLICT", {
          code: "USERNAME_IS_ALREADY_TAKEN",
          message: "Ese username ya está en uso",
        });
      }
      // `User.name` es NOT NULL: sin nombre se guarda la parte local del email.
      if (typeof body.name !== "string" || body.name.trim().length === 0) {
        const email = typeof body.email === "string" ? body.email : "";
        return { context: { body: { ...body, name: email.split("@")[0] } } };
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email") return;
      const returned = ctx.context.returned as
        | { user?: { id?: string }; token?: unknown }
        | undefined;
      // Better Auth responde 200 con un Usuario sintético cuando el email ya
      // existe (protección anti-enumeración). El ticket #26 pide 409 explícito:
      // si el id devuelto no está en la base, el registro no creó nada.
      const id = returned?.user?.id;
      if (!id || returned?.token !== null) return;
      const exists = await prisma.user.findUnique({ where: { id }, select: { id: true } });
      if (exists) return;
      throw new APIError("CONFLICT", {
        code: "USER_ALREADY_EXISTS",
        message: "Ya existe una cuenta con ese email",
      });
    }),
  },
  baseURL: process.env.BETTER_AUTH_URL,
  // El build de producción se prueba en otro puerto que el dev server (el SW
  // solo se registra en producción). Sin esto Better Auth rechaza el login con
  // 403 INVALID_ORIGIN y, sin sesión, el proxy de Descargas responde 401.
  // ponytail: localhost + rangos privados de la LAN (192.168.x.x, 10.x.x.x) para
  // entrar desde el celular aunque el DHCP cambie la IP. Better Auth solo deja
  // que estos comodines numericos casen IPv4 reales (no 192.168.evil.com).
  // Un origen publico extra va en BETTER_AUTH_URL.
  // ponytail: los rangos LAN solo valen con una URL publica http (dev o build
  // local). Con BETTER_AUTH_URL en https (produccion real) se cierran.
  trustedOrigins: [
    "http://localhost:*",
    "http://127.0.0.1:*",
    ...(process.env.BETTER_AUTH_URL?.startsWith("https://")
      ? []
      : ["http://192.168.*.*:*", "http://10.*.*.*:*"]),
  ],
  secret: process.env.BETTER_AUTH_SECRET,
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 60 * 60,
    password: {
      hash: (password) => hash(password),
      verify: ({ hash: stored, password }) => verify(stored, password),
    },
    sendResetPassword: async ({ user, url }) => {
      const sender = getEmailSender();
      await sender({
        to: user.email,
        subject: "Restablece tu contraseña · Suki",
        html: await renderResetEmail(url),
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60,
    sendVerificationEmail: async ({ user, url }) => {
      const sender = getEmailSender();
      await sender({
        to: user.email,
        subject: "Verifica tu email · Suki",
        html: await renderVerificationEmail(url),
      });
    },
  },
  socialProviders: {
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          },
        }
      : {}),
    ...(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET
      ? {
          discord: {
            clientId: process.env.DISCORD_CLIENT_ID,
            clientSecret: process.env.DISCORD_CLIENT_SECRET,
          },
        }
      : {}),
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: false },
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      "/request-password-reset": { window: 60, max: 3 },
      "/send-verification-email": { window: 60, max: 3 },
    },
  },
  user: {
    additionalFields: {
      role: { type: "string", input: false },
    },
    deleteUser: { enabled: true },
  },
  advanced: {
    ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
    // Con HTTPS público la cookie lleva prefijo __Secure- y el atributo Secure
    // (auth.md). En el arnés la URL es http, así que ahí no aplica.
    useSecureCookies: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? false,
  },
  plugins: [
    // El proveedor falso del arnés (#27) se antepone a los built-in. Siempre
    // está en la tupla (un spread condicional la ensancha a array y borra la
    // inferencia de tipos del plugin username); sin OAUTH_PROVIDER=fake su
    // config va vacía y mandan Google/Discord reales.
    fakeOAuthPlugin(fakeOAuthEnabled ? process.env.BETTER_AUTH_URL ?? "" : null),
    username({
      minUsernameLength: 3,
      maxUsernameLength: 20,
      displayUsername: false,
      immutableUsername: true,
      usernameValidator: (value) =>
        /^[a-z][a-z0-9_]{2,19}$/i.test(value) &&
        !RESERVED_USERNAMES.has(value.toLowerCase()),
    }),
    nextCookies(),
  ],
});

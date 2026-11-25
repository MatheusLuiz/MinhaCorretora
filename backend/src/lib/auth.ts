import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { env } from "../env";
import { prisma } from "./prisma";
import { registrarAcesso } from "./log-acesso";

/**
 * Better Auth (roda no backend; o navegador chega aqui via frontend,
 * que repassa /api/* — por isso baseURL é a URL do frontend).
 * - Tabelas no schema "auth" (user, session, account, verification).
 * - A senha (hash) fica SOMENTE em auth.account.password.
 * - perfilId e setorId são campos adicionais do usuário (input: false:
 *   ninguém consegue preenchê-los pelo cliente; só o servidor).
 *   Sem perfil, o usuário não acessa nenhuma tela.
 * - Login, logout e falha de login vão para auditoria.log_acesso.
 */
export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  basePath: "/api/auth",
  trustedOrigins: env.ORIGENS_FRONTEND,

  emailAndPassword: {
    enabled: true,
    // Cadastro público DESLIGADO: usuários são criados pelo administrador
    // (Configurações › Acessos › Usuários ou `npm run criar-admin -w backend`).
    disableSignUp: true,
  },

  user: {
    additionalFields: {
      perfilId: { type: "number", required: false, input: false },
      setorId: { type: "number", required: false, input: false },
      // false = desabilitado: não entra (bloqueado no login) e não acessa nada.
      ativo: { type: "boolean", required: false, input: false, defaultValue: true },
    },
  },

  advanced: {
    // Atrás do frontend: o IP real do cliente vem em x-forwarded-for.
    ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Usuário desabilitado não entra, mesmo com a senha certa.
      if (ctx.path === "/sign-in/email") {
        const email = typeof ctx.body?.email === "string" ? ctx.body.email.trim().toLowerCase() : "";
        if (email) {
          const u = await prisma.user.findUnique({ where: { email }, select: { id: true, ativo: true } });
          if (u && !u.ativo) {
            await registrarAcesso({
              evento: "falha_login",
              usuarioId: u.id,
              email,
              headers: ctx.request?.headers ?? ctx.headers,
              detalhe: "usuário desabilitado",
            });
            throw new APIError("FORBIDDEN", { message: "Usuário desabilitado. Procure o administrador do sistema." });
          }
        }
        return;
      }

      // Logout: a sessão ainda existe ANTES do endpoint rodar.
      if (ctx.path !== "/sign-out") return;
      const sessao = await getSessionFromCtx(ctx);
      if (sessao) {
        await registrarAcesso({
          evento: "logout",
          usuarioId: sessao.user.id,
          email: sessao.user.email,
          headers: ctx.request?.headers ?? ctx.headers,
        });
      }
    }),

    // Login com sucesso ou falha. Falha não cria sessão, por isso não
    // dá para usar databaseHooks: o resultado é olhado aqui.
    after: createAuthMiddleware(async (ctx) => {
      if (!ctx.path.startsWith("/sign-in")) return;
      const headers = ctx.request?.headers ?? ctx.headers;
      const email = typeof ctx.body?.email === "string" ? ctx.body.email : null;
      const retorno = ctx.context.returned;

      if (retorno instanceof APIError) {
        await registrarAcesso({
          evento: "falha_login",
          email,
          headers,
          detalhe: `${ctx.path}: ${retorno.status} ${retorno.message}`,
        });
        return;
      }

      const nova = ctx.context.newSession;
      if (nova) {
        await registrarAcesso({
          evento: "login",
          usuarioId: nova.user.id,
          email: nova.user.email,
          headers,
          detalhe: ctx.path,
        });
      }
    }),
  },
});

export type Sessao = typeof auth.$Infer.Session;

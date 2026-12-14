import { existsSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { parse } from 'dotenv';
import type { NextConfig } from 'next';

// O .env fica na raiz do projeto. Do .env o frontend só precisa de
// BACKEND_URL — de propósito NÃO carrega o resto (senhas do banco etc.).
function lerBackendUrl(): string {
  if (process.env.BACKEND_URL) return process.env.BACKEND_URL;
  const arquivo = resolve(process.cwd(), '../.env');
  if (existsSync(arquivo)) {
    const valor = parse(readFileSync(arquivo)).BACKEND_URL;
    if (valor) return valor;
  }
  return 'http://127.0.0.1:3333';
}

const BACKEND_URL = lerBackendUrl();

// IPs desta máquina na rede (ex.: 192.168.0.10). Lidos ao subir o servidor, então
// acompanham troca de IP. 16/11/2026.
function ipsDaMaquina(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}

const nextConfig: NextConfig = {
  // Build de TESTE em outra pasta (NEXT_DIST_DIR=.next-teste): `next build` na .next sobrescreve o
  // `next dev` que está rodando e quebra a hidratação (servidor com a versão antiga). 11/11/2026.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Disponível para o código de servidor (src/lib/api-servidor.ts).
  env: { BACKEND_URL },
  cacheComponents: true,
  partialPrefetching: true,
  // Esconde o indicador "N" do Next.js que aparece no canto da tela em `next dev`.
  devIndicators: false,
  // Não anuncia "x-powered-by: Next.js" (01/12/2026: revisão de segurança antes da produção).
  poweredByHeader: false,
  // Cabeçalhos de segurança em todas as respostas (telas e /api/*). Sem HSTS aqui: só faz sentido com
  // HTTPS, e quem termina o HTTPS (IIS/nginx na frente) é que deve mandá-lo.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Ninguém abre o sistema dentro de um iframe de outro site (clickjacking).
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          // O navegador não "adivinha" o tipo do arquivo (download de planilha/arquivo enviado).
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Endereço completo (com filtros e ids) não vaza para outros sites.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        ],
      },
    ];
  },
  // O repasse de /api/* para o backend corta o corpo em 10 MB por padrão. O RptAnaliseProducao do ciclo
  // inteiro (13 MB, 17 MB em base64) dava "Não foi possível concluir" (26/11/2026). O backend aceita até 40 MB.
  experimental: { proxyClientMaxBodySize: '40mb' },
  // Em `next dev`, sem isto o Next bloqueia os scripts quando a tela é aberta pelo IP da
  // máquina (http://10.x.x.x:3000) em vez de localhost. A página fica sem JavaScript e o login não funciona.
  allowedDevOrigins: ipsDaMaquina(),
  // Sem Tailwind: o visual é o CSS próprio do modelo (src/styles), copiado do projeto antigo.

  // Tudo em /api/* vai para o backend (Fastify). Para o navegador, telas e
  // API ficam na mesma origem: sem CORS e o cookie de sessão funciona direto.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${BACKEND_URL}/api/:path*` }];
  },
};

export default nextConfig;

/**
 * Entrada de PRODUÇÃO do backend (npm start). Define NODE_ENV=production ANTES de carregar qualquer módulo
 * (o Better Auth, o Fastify e o env.ts leem na carga) e sobe o servidor. Funciona igual no Windows e no
 * Linux, sem depender de `set`/`export` no script. Em desenvolvimento: npm run dev (src/server.ts).
 */
process.env.NODE_ENV = 'production';
await import('./server');

export {};

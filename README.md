# MinhaCorretora — sistema para corretora de seguros

Sistema web de uma corretora de seguros: clientes, cotações (inclusive pelas APIs
das seguradoras), apólices, atendimentos e sinistros, comissões pelo extrato de cada
seguradora (com o vínculo automático de cada linha à apólice), pendências
administrativas e financeiras, relatórios, tela de início com cartões e atalhos por
perfil, e dashboards (produção, projeção de renovação, comissões por mês e ano,
clientes e comissão sem vínculo).

> Este repositório traz **só o código e a estrutura do banco**. Não há dados de
> clientes, apólices, funcionários nem arquivos importados: o banco nasce vazio.

## Stack

| Camada   | Tecnologia                                                          |
|----------|---------------------------------------------------------------------|
| Frontend | Next.js 16 (App Router) · React 19 · TypeScript · CSS próprio       |
| Backend  | Node.js · Fastify 5 · TypeScript · Better Auth                      |
| Banco    | PostgreSQL · Prisma 7 (schema e migrations)                         |

## Como rodar localmente

### 1. Pré-requisitos

- Node.js 22 ou superior
- PostgreSQL 16 ou superior

### 2. Banco de dados

Crie dois usuários e o banco: `minhacorretora`, dono das tabelas (usado só pelas
migrations), e `minhacorretora_app`, que só lê e grava dados (usado pela aplicação).
**Troque as senhas.**

```sql
CREATE ROLE minhacorretora     LOGIN CREATEDB PASSWORD 'troque-esta-senha';
CREATE ROLE minhacorretora_app LOGIN PASSWORD 'troque-esta-senha';
CREATE DATABASE minhacorretora OWNER minhacorretora;
```

### 3. Configuração

```bash
cp .env.example .env      # preencha as senhas e o BETTER_AUTH_SECRET
npm install               # instala os três workspaces e gera o Prisma Client
npm run db:deploy         # aplica as migrations
npm run criar-admin -w backend   # primeiro administrador (pede nome, e-mail e senha)
```

### 4. Subir

```bash
npm run dev               # backend em :3333 e frontend em http://localhost:3000
```

## Comandos úteis

| Comando                   | O que faz                                        |
|---------------------------|--------------------------------------------------|
| `npm run dev`             | Backend e frontend juntos, em modo watch         |
| `npm run typecheck`       | Checagem de tipos do backend e do frontend       |
| `npm run lint`            | ESLint do frontend                               |
| `npm test -w backend`     | Testes do backend                                |
| `npm test -w frontend`    | Testes do frontend                               |
| `npm run db:status`       | Situação das migrations                          |
| `npm run db:deploy`       | Aplica as migrations pendentes                   |
| `npm run db:generate`     | Gera o Prisma Client de novo                     |

## Princípios

- **Migration aplicada não se edita**: crie uma nova (`npm run migrate:criar -w db`).
- A aplicação conecta com `minhacorretora_app`, que **não** tem DDL; nos logs de
  auditoria só pode `SELECT` e `INSERT`.
- Cadastro público desligado: usuários são criados pelo administrador.
- Credenciais das APIs das seguradoras ficam só no `.env`; o banco guarda apenas o
  **nome** da variável.
- Arquivos importados (relatórios, extratos) ficam em disco, na pasta `ARQUIVOS_DIR`
  do `.env`, não no banco: inclua essa pasta no backup.
- Segredos só no `.env`, que **nunca** vai para o git (veja `.gitignore`).

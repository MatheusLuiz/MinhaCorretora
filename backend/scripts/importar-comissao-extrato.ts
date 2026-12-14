/**
 * Importa EXTRATOS DE COMISSÃO de uma seguradora a partir de arquivos no disco (o mesmo que enviar pela tela
 * Importar dados → sistema da seguradora → modelo Comissão). Os arquivos ficam guardados em app.comissao_arquivo.
 *
 *   npm run importar:comissao-extrato -w backend -- --seguradora=Sancor --usuario=<email> "C:\...\REP-1.xlsx" "C:\...\REP-2.xlsx"
 */
import '../src/config/env';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { prisma } from '../src/config/prisma';
import { guardarArquivo, sha256 } from '../src/services/arquivos';
import { importarExtratos } from '../src/services/importacao-comissao';

const args = process.argv.slice(2);
const opcao = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const arquivos = args.filter((a) => !a.startsWith('--'));
const nomeSeg = opcao('seguradora');
const email = opcao('usuario');
if (!nomeSeg || !email || !arquivos.length || arquivos.some((a) => !existsSync(a))) {
  console.error('Uso: npm run importar:comissao-extrato -w backend -- --seguradora=<nome> --usuario=<email> "<arquivo>" [...]');
  process.exit(1);
}

(async () => {
  const seg = await prisma.seguradora.findFirst({ where: { nome: { equals: nomeSeg, mode: 'insensitive' } }, select: { id: true, nome: true } });
  if (!seg) throw new Error(`Seguradora "${nomeSeg}" não encontrada.`);
  const modelo = await prisma.importacao_modelo.findFirst({
    where: { tipo: 'comissao', ativo: true, sistema_ref: { seguradora_id: seg.id, ativo: true } },
    select: { id: true },
  });
  if (!modelo) throw new Error(`A ${seg.nome} não tem modelo de comissão ativo (grupo Porto: importar pela Porto Seguro).`);
  const usuario = await prisma.user.findFirst({ where: { email }, select: { id: true } });
  if (!usuario) throw new Error(`Usuário ${email} não encontrado.`);

  const ids: number[] = [];
  for (const f of arquivos) {
    const conteudo = readFileSync(f);
    // o mesmo arquivo já guardado (rodada anterior, mesmo hash): reaproveita
    const existente = await prisma.comissao_arquivo.findFirst({
      where: { seguradora_id: seg.id, arquivo: { sha256: sha256(conteudo) } },
      select: { id: true },
    });
    if (existente) {
      ids.push(existente.id);
      continue;
    }
    const g = await guardarArquivo({ nome: basename(f), bytes: conteudo, origem: 'comissao_extrato', usuarioId: usuario.id });
    const a = await prisma.comissao_arquivo.create({
      data: { seguradora_id: seg.id, modelo_id: modelo.id, nome: g.nome, tamanho: g.tamanho, arquivo_id: g.id, usuario_id: usuario.id },
      select: { id: true },
    });
    ids.push(a.id);
  }
  const r = await importarExtratos(ids);
  for (const a of r.arquivos) console.log(`#${a.id} ${a.nome}: ${a.situacao}. ${a.observacao}`);
  console.log(
    `${r.seguradora}: ${r.linhas} linhas gravadas (${r.repetidas} repetidas entre arquivos), R$ ${r.valor.toFixed(2)}, ` +
      `pagamentos ${r.periodo?.de} a ${r.periodo?.ate}. Substituídas: ${r.substituidas}. Baixas do Quiver cobertas pelo extrato: ${r.quiverRemovidas}. Apólices com comissão pelo % do extrato: ${r.apolicesComissao}.`,
  );
})()
  .catch((e) => {
    console.error('Falhou:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

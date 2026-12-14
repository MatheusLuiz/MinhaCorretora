/**
 * Grupo de produção escolhido ao ABRIR a cotação de ramo com veículo (usuário, 11/11/2026: "se for
 * ramo do tipo auto, eu devo selecionar o grupo ... teleport - loja, teleport - escritorio, ou credi
 * deve aparecer por obrigatório aquelas opções de loja e etc... e o produtor também").
 *
 * O grupo não é gravado na cotação: ele vira canal + local + produtor, que é de onde a apólice
 * calcula o grupo (app.fn_grupo_producao) — então o escolhido e o calculado batem:
 *  - Escritório: sem canal, produtor da corretora (funcionário);
 *  - Teleport - Loja: canal Teleport + loja, produtor DE LOJA;
 *  - Teleport - Escritório: canal Teleport + loja, produtor da corretora;
 *  - grupo sem código (Credi, Porto Atendimento…): o canal que "conta no grupo" + o local que ele
 *    pede (Credi → PA), produtor da corretora.
 * Ramo sem veículo não pergunta o grupo: Escritório (sem canal) e produtor da corretora.
 *
 * semCotacao (usuário, 13/11/2026): Teleport - Loja, Teleport - Escritório e Porto Atendimento não
 * abrem cotação — o cliente é salvo e vira uma pendência de importação (quadro do administrativo).
 */
import { prisma } from '../config/prisma';

export interface GrupoCotacao {
  id: number;
  nome: string;
  canalId: number | null;
  /** o local que o grupo pede: loja ou PA da Credi */
  exige: 'loja' | 'pa' | null;
  /** de quem é o produtor: corretora (funcionário) ou loja (produtor de loja) */
  produtor: 'corretora' | 'loja';
  /** grupo_producao.sem_cotacao: não abre cotação, vira pendência de importação */
  semCotacao: boolean;
}

export async function gruposDaCotacao(): Promise<GrupoCotacao[]> {
  const [grupos, canais] = await Promise.all([
    prisma.grupo_producao.findMany({
      where: { ativo: true, uso_producao: true },
      orderBy: { id: 'asc' },
      select: { id: true, nome: true, codigo: true, sem_cotacao: true },
    }),
    prisma.canal_venda.findMany({ where: { ativo: true }, orderBy: { id: 'asc' }, select: { id: true, exige_local: true, grupo_producao_id: true } }),
  ]);
  // Canal Teleport: o que pede loja e não "conta" em grupo fixo (o grupo vem do produtor).
  const teleport = canais.find((k) => k.exige_local === 'loja' && k.grupo_producao_id === null) ?? null;
  const exige = (v: string | null) => (v === 'loja' || v === 'pa' ? v : null);
  const lista: GrupoCotacao[] = [];
  for (const g of grupos) {
    if (g.codigo === 'ESCRITORIO') {
      lista.push({ id: g.id, nome: g.nome, canalId: null, exige: null, produtor: 'corretora', semCotacao: g.sem_cotacao });
    } else if (g.codigo === 'TELEPORT_LOJA' || g.codigo === 'TELEPORT_ESCRITORIO') {
      if (!teleport) continue;
      lista.push({
        id: g.id,
        nome: g.nome,
        canalId: teleport.id,
        exige: exige(teleport.exige_local),
        produtor: g.codigo === 'TELEPORT_LOJA' ? 'loja' : 'corretora',
        semCotacao: g.sem_cotacao,
      });
    } else {
      const k = canais.find((x) => x.grupo_producao_id === g.id);
      if (!k) continue; // grupo sem canal não recebe cotação
      lista.push({ id: g.id, nome: g.nome, canalId: k.id, exige: exige(k.exige_local), produtor: 'corretora', semCotacao: g.sem_cotacao });
    }
  }
  return lista;
}

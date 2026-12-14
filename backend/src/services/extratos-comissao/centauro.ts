/**
 * CENTAURO (usuário, 10/12/2026): CSV "ComissoesPagas…(Sheet 1).csv" do portal, em Latin-1, separado por ";":
 * Contrato;Emissao;Parcela;Extrato;Cliente;Ramo;Apolice;Produto;Data_Quitacao;Vencimento;Tipo;Premio_Liquido;
 * Percentual;Receita;Vlr_Fat_Cancelada. Uma linha por COBERTURA (Vida, Acidentes Pessoais, Funeral …) da parcela.
 * Tipo AG = agenciamento (100% da 1ª parcela), CM = comissão. O arquivo não traz a data do pagamento à corretora:
 * entra pela DATA DE QUITAÇÃO (decisão do usuário, 10/12/2026). Lote = nº do extrato.
 * Apólice "1391.01.020355" (produto.sucursal.número): o Quiver grava às vezes inteiro, às vezes só o final ("000197")
 * ou sem pontos ("139101020686") — grava apólice = último bloco e ramo = os dois primeiros sem ponto (ver casa()).
 */
import { dia, numBr, texto, type LinhaExtrato } from './comum';

export function lerCentauro(conteudo: Buffer, nome: string): LinhaExtrato[] {
  const txt = conteudo.toString(conteudo.includes(Buffer.from([0xc3])) ? 'utf8' : 'latin1');
  const linhas = txt.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(';'));
  const cab = (linhas[0] ?? []).map((c) => c.trim().replace(/^﻿/, ''));
  for (const c of ['Extrato', 'Apolice', 'Data_Quitacao', 'Tipo', 'Receita'])
    if (!cab.includes(c)) throw new Error(`${nome}: não é o relatório de comissões pagas da Centauro (sem a coluna "${c}").`);
  const col = (r: string[], c: string) => r[cab.indexOf(c)]?.trim() ?? '';
  const TIPO: Record<string, string> = { AG: 'Agenciamento', CM: 'Comissão' };
  const saida: LinhaExtrato[] = [];
  const vistas = new Map<string, number>();
  for (const r of linhas.slice(1)) {
    const data = dia(col(r, 'Data_Quitacao'));
    const valor = numBr(col(r, 'Receita'));
    if (!data || valor === null) throw new Error(`${nome}: linha sem data de quitação ou receita (${r.join(';').slice(0, 120)}).`);
    const ap = col(r, 'Apolice').match(/^(\d+)\.(\d+)\.(\d+)$/);
    const extrato = col(r, 'Extrato');
    const pct = numBr(col(r, 'Percentual'));
    const base = r.map((v) => v.trim()).join('\u0001');
    const n = (vistas.get(base) ?? 0) + 1; // linhas idênticas no mesmo arquivo não somem
    vistas.set(base, n);
    saida.push({
      data_recebimento: data,
      cliente: texto(col(r, 'Cliente')),
      apolice: ap ? ap[3]! : texto(col(r, 'Apolice')),
      endosso: texto(col(r, 'Emissao')),
      parcela: texto(col(r, 'Parcela')),
      ramo: ap ? ap[1]! + ap[2]! : null,
      tipo_parcela: TIPO[col(r, 'Tipo')] ?? texto(col(r, 'Tipo')),
      tipo_documento: [`Extrato ${extrato}`, texto(col(r, 'Ramo')), texto(col(r, 'Produto'))].filter(Boolean).join(' · '),
      recibo: extrato,
      premio: numBr(col(r, 'Premio_Liquido')),
      percentual: pct,
      valor,
      ramoCadastro: null,
      lote: extrato,
      assinatura: `${base}\u0001${n}`,
    });
  }
  return saida;
}

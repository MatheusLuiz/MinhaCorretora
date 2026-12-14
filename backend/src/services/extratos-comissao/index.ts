/**
 * Leitores dos extratos de comissão, um arquivo por seguradora. Seguradora nova: criar <seguradora>.ts
 * (devolve LinhaExtrato[] e confere a soma com o total do extrato) e registrar em LEITORES.
 */
import { chave } from '../../util/planilhas';
import type { Leitor } from './comum';
import { lerSancor } from './sancor';
import { lerPortoQualquer } from './porto';
import { lerTokio } from './tokio';
import { lerHdi, lerSantander } from './hdi';
import { lerAllianz } from './allianz';
import { lerYelum } from './yelum';
import { lerSuhai } from './suhai';
import { lerChubb } from './chubb';
import { lerAxa } from './axa';
import { lerZurich } from './zurich';
import { lerMapfre } from './mapfre';
import { lerEzze } from './ezze';
import { lerCentauro } from './centauro';
import { lerBradesco } from './bradesco';

export type { LinhaExtrato } from './comum';

/** Leitor por seguradora (chave do nome). Seguradora sem leitor: o arquivo fica "aguardando". */
const LEITORES: Record<string, Leitor> = {
  SANCOR: lerSancor,
  'PORTO SEGURO': lerPortoQualquer,
  'TOKIO MARINE': lerTokio,
  HDI: lerHdi,
  ALLIANZ: lerAllianz,
  YELUM: lerYelum,
  SUHAI: lerSuhai,
  CHUBB: lerChubb,
  'AXA SEGUROS': lerAxa,
  ZURICH: lerZurich,
  MAPFRE: lerMapfre,
  'SANTANDER AUTO': lerSantander,
  EZZE: lerEzze,
  CENTAURO: lerCentauro,
  'BRADESCO SEGUROS': lerBradesco,
};

/** Só para conferência por script (scripts/ e testes): o leitor de uma seguradora. */
export const leitorDe = (seguradora: string) => LEITORES[chave(seguradora)];

export const temLeitor = (seguradora: string) => !!LEITORES[chave(seguradora)];

/**
 * Formato do arquivo que cada leitor lê (usuário, 03/12/2026: "ao selecionar o modelo deve especificar o formato do
 * arquivo que deve ser importado"). A tela mostra e só deixa escolher estes tipos. Mesma chave de LEITORES.
 */
const FORMATOS: Record<string, string[]> = {
  SANCOR: ['.xlsx'],
  // .do = HTML do portal; .xlsx/.xltx = planilha do chamado (meses fora dos 180 dias do portal)
  'PORTO SEGURO': ['.do', '.htm', '.html', '.xlsx', '.xltx'],
  'TOKIO MARINE': ['.pdf'],
  HDI: ['.csv'],
  ALLIANZ: ['.pdf'],
  YELUM: ['.csv'],
  SUHAI: ['.xlsx'],
  CHUBB: ['.txt'],
  'AXA SEGUROS': ['.pdf'],
  ZURICH: ['.txt'],
  MAPFRE: ['.xlsx'],
  'SANTANDER AUTO': ['.csv'],
  EZZE: ['.pdf'],
  CENTAURO: ['.csv'],
  // .zip = como o portal entrega (Extrato massivo); .xls = o de dentro
  'BRADESCO SEGUROS': ['.zip', '.xls'],
};

/** Extensões aceitas para a seguradora; null = ainda sem leitor (aceita qualquer extrato, fica guardado). */
export const formatoDe = (seguradora: string): string[] | null => FORMATOS[chave(seguradora)] ?? null;

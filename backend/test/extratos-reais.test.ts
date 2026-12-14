/**
 * Conferência com os EXTRATOS REAIS das seguradoras (pasta RELATORIOS_DIR, padrão Documents\Seguradoras\Relatorios).
 * Cada arquivo passa pelo leitor da seguradora, que confere a soma das linhas com o total do extrato.
 * Só lê (não grava nada) e nenhum dado de cliente vai para o repositório. Sem a pasta (outra máquina), é pulado.
 * Arquivo novo que falhar aqui = a seguradora mudou o formato: ajustar o leitor em services/importacao-comissao.ts.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join, relative } from 'node:path';
import { leitorDe } from '../src/services/importacao-comissao';

const DIR = process.env.RELATORIOS_DIR ?? join(homedir(), 'Documents', 'Seguradoras', 'Relatorios');

/** pasta → seguradora, extensões que o leitor aceita, extensões que ele deve RECUSAR com aviso. */
const SEGURADORAS: { pasta: string; seguradora: string; aceita: string[]; recusa: string[] }[] = [
  { pasta: '6 - Sancor', seguradora: 'Sancor', aceita: ['.xlsx'], recusa: [] },
  { pasta: '7 - Porto Seguro', seguradora: 'Porto Seguro', aceita: ['.do', '.xlsx'], recusa: [] },
  { pasta: '8 - Tokio Marine', seguradora: 'Tokio Marine', aceita: ['.pdf'], recusa: ['.xlsx'] },
  { pasta: '9 - Allianz', seguradora: 'Allianz', aceita: ['.pdf'], recusa: ['.xlsx'] },
  { pasta: '10 - HDI', seguradora: 'HDI', aceita: ['.csv'], recusa: [] },
  { pasta: '11 - Yelum', seguradora: 'Yelum', aceita: ['.csv'], recusa: ['.xlsx', '.pdf'] },
  { pasta: '12 - Suhai', seguradora: 'Suhai', aceita: ['.xlsx'], recusa: [] },
  { pasta: '13 - Chubb', seguradora: 'Chubb', aceita: ['.txt'], recusa: ['.csv', '.pdf'] },
  { pasta: '14 - Axa', seguradora: 'Axa Seguros', aceita: ['.pdf'], recusa: ['.xlsx'] },
  { pasta: '15 - Zurich', seguradora: 'Zurich', aceita: ['.txt'], recusa: [] },
];

// a pasta "Produção" da seguradora guarda os relatórios de produção (Porto: Apólices_JM314J.xlsx), não extratos
const arquivos = (d: string): string[] =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? (/^produ[cç][aã]o$/i.test(n) ? [] : arquivos(join(d, n))) : [join(d, n)]));

for (const s of SEGURADORAS) {
  const pasta = join(DIR, s.pasta);
  const existe = existsSync(pasta);
  describe(`extratos reais: ${s.seguradora}`, { skip: existe ? false : `sem a pasta ${pasta}` }, () => {
    const todos = existe ? arquivos(pasta) : [];
    const ler = leitorDe(s.seguradora)!;

    it('todo extrato lido, com linhas e soma batendo com o total', () => {
      const lidos = todos.filter((f) => s.aceita.includes(extname(f).toLowerCase()));
      assert.ok(lidos.length > 0, 'nenhum extrato na pasta');
      const falhas: string[] = [];
      for (const f of lidos) {
        try {
          if (!ler(readFileSync(f), relative(DIR, f)).length) falhas.push(`${relative(DIR, f)}: nenhuma linha`);
        } catch (e) {
          falhas.push((e as Error).message);
        }
      }
      assert.deepEqual(falhas, [], `${falhas.length} de ${lidos.length} extratos com problema`);
    });

    if (s.recusa.length)
      it(`arquivo do tipo errado (${s.recusa.join(', ')}) é recusado com aviso`, () => {
        for (const f of todos.filter((x) => s.recusa.includes(extname(x).toLowerCase()))) {
          assert.throws(() => ler(readFileSync(f), 'arquivo'), /arquivo: (envie|não é|da Chubb|da AXA)/);
        }
      });
  });
}

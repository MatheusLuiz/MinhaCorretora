'use client';

import { useRef, useState } from 'react';

import { TelaRelatorio } from '@/components/relatorios/TelaRelatorio';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { formatarInteiro, formatarMoeda } from '@/lib/formatos';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

/**
 * Financeiro › Parcelas pendentes (tela "parcelas_pendentes"; usuário, 13/11/2026: "Financeiro pode colocar a de parcelas
 * pendentes"). Parcelas de comissão em aberto, do relatório de comissões pendentes do Quiver
 * (RptComissaoPend). "Enviar relatório" troca a carga anterior inteira pelo arquivo novo.
 * Mesmo desenho dos Relatórios: filtros, 3 números, tabela agrupada e Excel parcela a parcela.
 */

/** Conteúdo do arquivo em base64 (sem o prefixo data:). */
function base64(arquivo: File): Promise<string> {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => falha(r.error);
    r.readAsDataURL(arquivo);
  });
}

export default function Financeiro(): React.JSX.Element {
  const permissao = usePermissaoTela('parcelas_pendentes');
  const entrada = useRef<HTMLInputElement>(null);
  const [versao, setVersao] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  async function enviar(arquivo: File) {
    setEnviando(true);
    setAviso(null);
    try {
      const r = await api<{ parcelas: number; total: number; ligadasApolice: number }>('/api/financeiro/pendentes/importar', {
        metodo: 'POST',
        corpo: { arquivo: { nome: arquivo.name, conteudo: await base64(arquivo) } },
      });
      setAviso({
        tipo: 'ok',
        texto: `${arquivo.name}: ${formatarInteiro(r.parcelas)} parcelas pendentes, ${formatarMoeda(r.total)} (${formatarInteiro(r.ligadasApolice)} ligadas a apólices do sistema).`,
      });
      setVersao((v) => v + 1);
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagemDeErro(e) });
    } finally {
      setEnviando(false);
      if (entrada.current) entrada.current.value = '';
    }
  }

  return (
    <>
      <TelaRelatorio
        chave="pendentes"
        titulo="Parcelas pendentes"
        descricao="Comissões em aberto no Quiver (relatório de comissões pendentes); vencida = previsão de pagamento já passou"
        versao={versao}
        filtros={[
          { nome: 'de', rotulo: 'Previsão de', tipo: 'data' },
          { nome: 'ate', rotulo: 'até', tipo: 'data' },
          { nome: 'situacao', rotulo: 'Situação', tipo: 'select', opcoes: 'situacoes', vazio: 'Todas' },
          { nome: 'seguradora', rotulo: 'Seguradora', tipo: 'select', opcoes: 'seguradorasQuiver', vazio: 'Todas' },
          { nome: 'ramo', rotulo: 'Ramo', tipo: 'select', opcoes: 'ramos', vazio: 'Todos' },
          { nome: 'agrupar', rotulo: 'Agrupar por', tipo: 'select', opcoes: 'agrupar' },
        ]}
        acoes={
          permissao?.incluir && (
            <>
              <input
                ref={entrada}
                type="file"
                accept=".csv,.xlsx"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void enviar(f);
                }}
              />
              <button
                type="button"
                className="botao botao--primario"
                onClick={() => entrada.current?.click()}
                disabled={enviando}
                title="Quiver › Comissões › Pendentes (RptComissaoPend), em CSV ou XLSX. Substitui o relatório anterior."
              >
                {enviando ? 'Enviando…' : 'Enviar relatório'}
              </button>
              {aviso && (
                <span className={`relatorio__aviso relatorio__aviso--${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>
                  {aviso.texto}
                </span>
              )}
            </>
          )
        }
      />
    </>
  );
}

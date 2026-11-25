'use client';

import { useEffect, useState } from 'react';

import { PainelCadastro } from '@/components/cadastros/PainelCadastro';
import type { Registro } from '@/components/cadastros/tipos';
import { Modal } from '@/components/Modal';
import { api, mensagemDeErro } from '@/lib/api-cliente';
import { usePermissaoTela } from '@/lib/permissoes-cliente';

interface LinhaPermissao {
  telaId: number;
  codigo: string;
  nome: string;
  configuracao: boolean;
  visualizar: boolean;
  incluir: boolean;
  editar: boolean;
  excluir: boolean;
}

const ACOES = [
  { chave: 'visualizar', rotulo: 'Ver' },
  { chave: 'incluir', rotulo: 'Incluir' },
  { chave: 'editar', rotulo: 'Editar' },
  { chave: 'excluir', rotulo: 'Excluir' },
] as const;

/**
 * Configurações › Acessos › Perfis e permissões.
 * O cadastro do perfil é o painel genérico; o botão "Permissões" de cada
 * linha abre a matriz tela × ação.
 */
export function PainelPerfis(): React.JSX.Element {
  const [perfil, setPerfil] = useState<Registro | null>(null);
  return (
    <>
      <PainelCadastro
        recurso="perfis"
        acoesExtras={(r) => (
          <button type="button" className="cad-acao" onClick={() => setPerfil(r)}>
            Permissões
          </button>
        )}
      />
      {perfil && <MatrizPermissoes perfilId={Number(perfil.id)} nome={String(perfil.nome)} aoFechar={() => setPerfil(null)} />}
    </>
  );
}

function MatrizPermissoes({ perfilId, nome, aoFechar }: { perfilId: number; nome: string; aoFechar: () => void }) {
  const permissao = usePermissaoTela('perfil');
  const [linhas, setLinhas] = useState<LinhaPermissao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => {
    api<{ telas: LinhaPermissao[] }>(`/api/perfis/${perfilId}/permissoes`)
      .then((r) => setLinhas(r.telas))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, [perfilId]);

  const podeEditar = permissao?.editar === true;

  function alternar(telaId: number, acao: (typeof ACOES)[number]['chave'], valor: boolean) {
    setSalvo(false);
    setLinhas((ls) =>
      (ls ?? []).map((l) => {
        if (l.telaId !== telaId) return l;
        const n = { ...l, [acao]: valor };
        // Incluir/editar/excluir exigem ver; tirar "ver" tira tudo.
        if (acao !== 'visualizar' && valor) n.visualizar = true;
        if (acao === 'visualizar' && !valor) Object.assign(n, { incluir: false, editar: false, excluir: false });
        return n;
      }),
    );
  }

  function marcarTudo(valor: boolean) {
    setSalvo(false);
    setLinhas((ls) => (ls ?? []).map((l) => ({ ...l, visualizar: valor, incluir: valor, editar: valor, excluir: valor })));
  }

  async function salvar() {
    if (!linhas) return;
    setErro(null);
    setSalvando(true);
    try {
      await api(`/api/perfis/${perfilId}/permissoes`, { metodo: 'PUT', corpo: { permissoes: linhas } });
      setSalvo(true);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setSalvando(false);
    }
  }

  const grupos = linhas ? [
    { titulo: 'Telas', itens: linhas.filter((l) => !l.configuracao) },
    { titulo: 'Configurações', itens: linhas.filter((l) => l.configuracao) },
  ] : [];

  return (
    <Modal aberto aoFechar={aoFechar} titulo={`Permissões — ${nome}`} descricao="O que este perfil pode fazer em cada tela" tamanho="largo" alturaFixa>
      <div className="modal__conteudo cad-matriz">
        {!linhas && !erro && <p className="texto-discreto">Carregando…</p>}
        {erro && (
          <p className="alerta alerta--erro" role="alert">
            {erro}
          </p>
        )}
        {linhas && (
          <>
            {podeEditar && (
              <div className="cad-matriz__atalhos">
                <button type="button" className="cad-acao" onClick={() => marcarTudo(true)}>
                  Marcar tudo
                </button>
                <button type="button" className="cad-acao" onClick={() => marcarTudo(false)}>
                  Desmarcar tudo
                </button>
              </div>
            )}
            {grupos.map((g) => (
              <table className="tabela cad-matriz__tabela" key={g.titulo}>
                <thead>
                  <tr>
                    <th>{g.titulo}</th>
                    {ACOES.map((a) => (
                      <th key={a.chave} className="cad-matriz__acao">
                        {a.rotulo}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {g.itens.map((l) => (
                    <tr key={l.telaId}>
                      <td>{l.nome}</td>
                      {ACOES.map((a) => (
                        <td key={a.chave} className="cad-matriz__acao">
                          <input
                            type="checkbox"
                            aria-label={`${a.rotulo} em ${l.nome}`}
                            checked={l[a.chave]}
                            disabled={!podeEditar}
                            onChange={(e) => alternar(l.telaId, a.chave, e.target.checked)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
            <div className="cad-acoes-form cad-matriz__rodape">
              {salvo && <span className="cad-salvo">Permissões salvas.</span>}
              <button type="button" className="botao botao--discreto" onClick={aoFechar}>
                Fechar
              </button>
              {podeEditar && (
                <button type="button" className="botao botao--primario" onClick={() => void salvar()} disabled={salvando}>
                  {salvando ? 'Salvando…' : 'Salvar permissões'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

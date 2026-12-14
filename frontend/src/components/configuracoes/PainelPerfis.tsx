'use client';

import { PainelCadastro } from '@/components/cadastros/PainelCadastro';
import { EditorPermissoes } from '@/components/configuracoes/ArvorePermissoes';
import { EditorCartoesInicio } from '@/components/configuracoes/EditorCartoesInicio';
import { usePermissaoTela, useSouAdministrador } from '@/lib/permissoes-cliente';

/**
 * Configurações › Acessos › Perfis e permissões.
 * O cadastro do perfil é o painel genérico. Clicar no perfil abre o formulário com as abas Cadastro e Permissões
 * (usuário, 07/12/2026): a árvore módulo › item e, à direita, Visualizar/Criar/Editar/Excluir. Excluir só o
 * administrador libera.
 */
export function PainelPerfis(): React.JSX.Element {
  const permissao = usePermissaoTela('perfil');
  const souAdministrador = useSouAdministrador();

  return (
    <PainelCadastro
      recurso="perfis"
      abasExtras={(r) => [
        {
          rotulo: 'Permissões',
          conteudo: (
            <EditorPermissoes endereco={`/api/perfis/${String(r.id)}/permissoes`} editavel={permissao?.editar === true} podeExcluir={souAdministrador} />
          ),
        },
        // Cards do Início do perfil (usuário, 09/12/2026)
        {
          rotulo: 'Início',
          conteudo: (
            <EditorCartoesInicio
              endereco={`/api/perfis/${String(r.id)}/inicio`}
              editavel={permissao?.editar === true}
              aviso={<p className="texto-discreto">Cards de número que este perfil vê no Início. Só aparecem para quem pode ver a tela do card.</p>}
            />
          ),
        },
      ]}
    />
  );
}

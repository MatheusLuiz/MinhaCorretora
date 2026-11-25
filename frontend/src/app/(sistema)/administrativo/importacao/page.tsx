'use client';

import { PainelImportacao } from '@/components/configuracoes/PainelImportacao';
import { CabecalhoPainel } from '@/components/Titulo';

/**
 * Administrativo › Importar dados (tela "importacao"; usuário, 13/11/2026: "crie na sidebar a opção de
 * administrativo ... e as opções de importação de arquivos"). O mesmo painel que ficava em
 * Configurações › Importação: envia os relatórios do mês, simula e importa; histórico embaixo.
 */
export default function Pagina(): React.JSX.Element {
  return (
    <div className="painel painel--tela">
      <CabecalhoPainel titulo="Importar dados" descricao="Relatórios do Quiver e do Teleport: escolha o sistema e o modelo, envie e importe" />
      <PainelImportacao />
    </div>
  );
}

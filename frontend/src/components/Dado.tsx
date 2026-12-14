/**
 * Linha "rótulo: valor" de uma ficha (<dl>). Some quando não há valor.
 * `classe`: o estilo da ficha onde aparece (nova-cot__dado: cotação e atendimento; apolice-det__dado: apólice).
 */
export function Dado({
  rotulo,
  valor,
  classe = 'nova-cot__dado',
  largo = false,
}: {
  rotulo: string;
  valor: React.ReactNode;
  classe?: string;
  largo?: boolean;
}): React.JSX.Element | null {
  if (valor === null || valor === undefined || valor === '') return null;
  return (
    <div className={`${classe}${largo ? ` ${classe}--largo` : ''}`}>
      <dt>{rotulo}</dt>
      <dd>{valor}</dd>
    </div>
  );
}

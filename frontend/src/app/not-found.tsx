import Link from 'next/link';

/** Endereço inexistente fora das telas do sistema (ex.: /login/xyz). As do sistema caem em (sistema)/not-found.tsx. */
export default function NaoEncontrada(): React.JSX.Element {
  return (
    <main className="painel" style={{ maxWidth: 520, margin: '15vh auto', padding: '0 1rem' }}>
      <h1>Página não encontrada</h1>
      <p className="alerta alerta--aviso">Este endereço não existe.</p>
      <p>
        <Link href="/" className="botao botao--primario">
          Ir para o início
        </Link>
      </p>
    </main>
  );
}

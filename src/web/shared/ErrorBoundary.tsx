import { Component, type ReactNode } from 'react';

/** Se uma tela quebrar, mostra uma saída em vez de deixar a página em branco. Use `key={rota}` para recomeçar ao navegar. */
export class ErrorBoundary extends Component<{ home: string; nested?: boolean; children?: ReactNode }, { failed: boolean }> {
  constructor(p: { home: string; nested?: boolean; children?: ReactNode }) { super(p); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error('[tela]', e); }
  render() {
    if (!this.state.failed) return this.props.children;
    const Box = this.props.nested ? 'div' : 'main'; // dentro do app já existe um <main>
    return <Box className="screen crash" role={this.props.nested ? 'alert' : undefined}><h1 className="title">Algo deu errado nesta tela</h1><p className="lead">Seu progresso está salvo. Recarregue a página ou volte ao início.</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={() => location.reload()}>Recarregar</button><a className="btn btn-link" href={this.props.home}>Voltar ao início</a></Box>;
  }
}
/** Falha ao baixar um pedaço do app (sem rede, ou o app foi atualizado com a página aberta). */
export const LoadFailed = () => <main className="screen crash"><h1 className="title">Não foi possível abrir o app</h1><p className="lead">Verifique sua internet e tente de novo.</p><button type="button" className="btn btn-primary btn-lg" onClick={() => location.reload()}>Tentar de novo</button></main>;

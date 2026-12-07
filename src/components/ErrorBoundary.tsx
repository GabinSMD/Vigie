import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** Change à chaque navigation : la barrière se réinitialise et réessaie l'affichage. */
  resetKey: string;
}

interface State {
  error: Error | null;
  resetKey: string;
}

/**
 * Barrière d'erreur des écrans : une erreur d'affichage ne vide plus toute l'application.
 * Le menu reste en place, l'écran fautif montre un message court. L'erreur va dans la console.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.resetKey ? { error: null, resetKey: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Écran non affiché :', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <>
        <header className="head">
          <h1 className="h1">Cet écran n'a pas pu s'afficher</h1>
        </header>
        <div className="body">
          <p className="det strong-ink">Une erreur a empêché l'affichage. Le menu reste disponible.</p>
          <button type="button" className="btn pri big" onClick={() => window.location.reload()}>
            Recharger
          </button>
        </div>
      </>
    );
  }
}

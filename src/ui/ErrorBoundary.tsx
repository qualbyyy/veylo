import { Component, type ErrorInfo, type ReactNode } from 'react';
import { APP_CONFIG } from '../core/appConfig';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Непредвиденная ошибка интерфейса',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[${APP_CONFIG.name} ErrorBoundary]`, error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-[var(--bg-shell)] p-6 text-center text-paper-ink">
          <div className="w-full max-w-md rounded-[28px] bg-[var(--bg-panel)] p-7">
            <h1 className="text-[16px] font-semibold">
              Произошла ошибка в {APP_CONFIG.name}
            </h1>
            <p className="mt-2 break-words rounded-2xl bg-[var(--bg-shell)] p-3 font-mono text-[11px] text-paper-muted">
              {this.state.message}
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="ui-cta rounded-full px-5 py-2 text-[12px] font-semibold"
              >
                Вернуться к работе
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="ui-press rounded-full bg-ui-control px-5 py-2 text-[12px] font-medium text-paper-ink hover:bg-paper-hover"
              >
                Перезагрузить
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

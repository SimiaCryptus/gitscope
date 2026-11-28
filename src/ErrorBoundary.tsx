import { Component, type ErrorInfo, type ReactNode } from "react";
import { buildDiagnosticsReport, createLogger, formatError } from "./logger";

const log = createLogger("error-boundary");

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  copied: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    log.error("Unhandled React render error", {
      ...formatError(error),
      componentStack: info.componentStack,
    });
  }

  private copyDiagnostics = () => {
    const report = buildDiagnosticsReport({
      fatalError: this.state.error ? formatError(this.state.error) : null,
    });
    navigator.clipboard
      ?.writeText(report)
      .then(() => this.setState({ copied: true }))
      .catch((err) => log.warn("Failed to copy diagnostics", formatError(err)));
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-screen" role="alert">
        <div className="crash-card">
          <span className="eyebrow">UNEXPECTED UI ERROR</span>
          <h1>GitScope ran into a problem.</h1>
          <p>
            Your local repositories in browser storage are safe. Reload the
            page, or copy the diagnostics bundle to include in a bug report.
          </p>
          <pre className="crash-stack">
            {this.state.error.message}
            {this.state.error.stack ? `\n\n${this.state.error.stack}` : ""}
          </pre>
          <div className="toolbar">
            <button
              className="primary"
              onClick={() => window.location.reload()}
            >
              Reload GitScope
            </button>
            <button className="secondary" onClick={this.copyDiagnostics}>
              {this.state.copied ? "Diagnostics copied" : "Copy diagnostics"}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

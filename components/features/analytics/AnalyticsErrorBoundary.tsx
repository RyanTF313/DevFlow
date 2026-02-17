"use client";

import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Catches errors in analytics content (e.g. query or render failures) so the rest
 * of the dashboard stays usable. Shows a fallback with retry.
 */
export class AnalyticsErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div
          className="border-border bg-muted/30 rounded-lg border p-6 text-center"
          role="alert"
        >
          <p className="text-muted-foreground text-sm">
            Something went wrong loading analytics. Please refresh the page.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="bg-primary text-primary-foreground hover:bg-primary/90 mt-3 rounded-md px-3 py-2 text-sm font-medium"
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

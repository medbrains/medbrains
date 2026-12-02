import type { ErrorInfo, ReactNode } from "react";
import { Component } from "react";
import { Alert, Button } from "@/components/ui";
import { reportScreenError } from "@/lib/error-tracking";

interface PartErrorBoundaryProps {
  /** What the part shows, in the fault text: "Consent couldn't load". */
  label: string;
  /** Refetches the part's data first, when a retry of the same data would fail the same way. */
  onRetry?: () => void;
  children: ReactNode;
}

interface PartErrorBoundaryState {
  error: Error | null;
}

/**
 * Keeps one card's crash inside that card. A malformed response for one card
 * used to reach the app-wide boundary and replace the whole patient record
 * with an error screen; here the card says it failed, offers a retry, and the
 * rest of the screen stays. Never renders nothing: a blank card reads as
 * "nothing to show" (authz rule 6).
 */
export class PartErrorBoundary extends Component<PartErrorBoundaryProps, PartErrorBoundaryState> {
  state: PartErrorBoundaryState = { error: null };

  /** Switches this part to its fault view; React calls it on a render error below. */
  static getDerivedStateFromError(error: Error): PartErrorBoundaryState {
    return { error };
  }

  /** Reports the crash, so a part failing quietly is still a bug somebody sees. */
  componentDidCatch(error: Error, info: ErrorInfo) {
    reportScreenError(error, info);
  }

  /** Tries the part again, e.g. after its data has been refetched. */
  private readonly retry = () => {
    this.props.onRetry?.();
    this.setState({ error: null });
  };

  /** The children, or the part's own fault with a retry. */
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Alert tone="danger" title={`${this.props.label} couldn't load`}>
        <Button tone="secondary" size="xs" onClick={this.retry}>
          Try again
        </Button>
      </Alert>
    );
  }
}

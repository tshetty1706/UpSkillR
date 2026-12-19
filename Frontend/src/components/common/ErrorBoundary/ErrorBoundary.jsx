import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import './ErrorBoundary.css';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && this.props.resetKey !== prevProps.resetKey) {
      this.setState({ hasError: false });
    }
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const {
        variant = 'inline',
        title = 'Something went wrong',
        message = 'An unexpected error occurred while displaying this content. Please reload the page to try again.'
      } = this.props;

      return (
        <div
          className={`upskillr-error-boundary upskillr-error-boundary--${variant}`}
          role="alert"
        >
          <div className="upskillr-error-boundary__card">
            <div className="upskillr-error-boundary__icon" aria-hidden="true">
              <AlertCircle size={28} />
            </div>
            <h2 className="upskillr-error-boundary__title">{title}</h2>
            <p className="upskillr-error-boundary__message">{message}</p>
            <button
              type="button"
              className="upskillr-error-boundary__btn"
              onClick={this.handleReload}
            >
              <RotateCcw size={16} />
              <span>Reload</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;

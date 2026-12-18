import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('Sorta runtime error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            minHeight: '100dvh',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '1rem',
            padding: '1.5rem',
            backgroundColor: '#020617',
            color: '#f8fafc',
            textAlign: 'center',
          }}
        >
          <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 900, letterSpacing: '0.05em' }}>
            SORTA
          </h1>
          <p style={{ margin: 0, color: '#cbd5e1', maxWidth: '340px', fontSize: '0.95rem' }}>
            Something unexpected happened while rendering today&apos;s puzzle.
          </p>
          <button
            type="button"
            className="action-button"
            onClick={() => window.location.reload()}
            style={{
              padding: '0.85rem 1.5rem',
              backgroundColor: '#06B6D4',
              color: '#020617',
              border: 'none',
              borderRadius: '8px',
              fontSize: '0.95rem',
              fontWeight: 800,
              cursor: 'pointer',
              letterSpacing: '0.05em',
            }}
          >
            RELOAD PUZZLE
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

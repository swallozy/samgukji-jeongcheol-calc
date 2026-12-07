import React from 'react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || '알 수 없는 화면 오류가 발생했습니다.',
    };
  }

  handleSafeReset = () => {
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // Ignore history reset error
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="app-shell" style={{ paddingTop: '48px' }}>
          <section className="card" style={{ maxWidth: '560px', margin: '0 auto' }}>
            <h2 className="card-title" style={{ color: 'var(--accent-crimson)' }}>
              화면을 표시하는 중 문제가 발생했습니다
            </h2>
            <p className="card-subtitle" style={{ marginTop: '8px' }}>
              공유 링크 데이터나 저장된 상태가 손상되었을 수 있습니다. 저장된 프리셋과 소모 이력은 안전하게 유지됩니다.
            </p>
            <pre className="share-pre" style={{ marginTop: '14px', maxHeight: '120px' }}>
              {this.state.message}
            </pre>
            <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
              <button type="button" className="btn btn-gold" onClick={this.handleSafeReset}>
                기본 화면으로 새로고침
              </button>
            </div>
          </section>
        </div>
      );
    }
    return this.props.children;
  }
}

import { Component, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Phase } from './state';
import CanisterScene from './scene/CanisterScene';
import QRFlood from './flood/QRFlood';
import SystemDirectory from './probe/SystemDirectory';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <pre className="error-screen">
          {String(this.state.error.message ?? this.state.error)}
        </pre>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [phase, setPhase] = useState<Phase>('idle');
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const handleBreak = () => {
    setPhase((current) => (current === 'idle' ? 'breaking' : current));
    timer.current = window.setTimeout(() => setPhase('flood'), 450);
  };

  return (
    <ErrorBoundary>
      <div className="app">
        <div className="stage">
          {phase !== 'flood' && <CanisterScene onBreak={handleBreak} />}
        </div>
        {phase !== 'flood' && <SystemDirectory />}
        {phase === 'idle' && (
          <div className="try-me" aria-hidden="true">
            TRY ME
          </div>
        )}
        {phase === 'flood' && <QRFlood />}
        <div className="vignette" aria-hidden="true" />
        <div className="grain" aria-hidden="true" />
      </div>
    </ErrorBoundary>
  );
}

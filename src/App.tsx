import { Component, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Phase } from './state';
import type { CanisterSettings } from './scene/canisterApp';
import CanisterScene from './scene/CanisterScene';
import QRFlood from './flood/QRFlood';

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
  const [settings, setSettings] = useState<CanisterSettings>({
    holdSensitivity: 1,
    orbitSensitivity: 1,
  });
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const handleBreak = () => {
    setPhase((p) => (p === 'idle' ? 'breaking' : p));
    timer.current = window.setTimeout(() => setPhase('flood'), 450);
  };

  return (
    <ErrorBoundary>
      <div className="app">
        <div className="stage">
          {phase !== 'flood' && <CanisterScene onBreak={handleBreak} settings={settings} />}
        </div>
        {phase !== 'flood' && (
          <section className="tuning-panel" aria-label="Interaction tuning">
            <div className="tuning-title">ORBIT // HOLD TUNER</div>
            <label className="tuning-control">
              <span>HOLD SENSITIVITY <b>{settings.holdSensitivity.toFixed(2)}</b></span>
              <input
                type="range"
                min="0.25"
                max="2.5"
                step="0.05"
                value={settings.holdSensitivity}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    holdSensitivity: Number(event.target.value),
                  }))
                }
              />
            </label>
            <label className="tuning-control">
              <span>ORBIT SENSITIVITY <b>{settings.orbitSensitivity.toFixed(2)}</b></span>
              <input
                type="range"
                min="0.25"
                max="3"
                step="0.05"
                value={settings.orbitSensitivity}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    orbitSensitivity: Number(event.target.value),
                  }))
                }
              />
            </label>
            <div className="tuning-note">RELEASE = RETURN TO 15° IDLE POSE</div>
          </section>
        )}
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

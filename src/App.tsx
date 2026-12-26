import { Component, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Phase } from './state';
import CanisterScene from './scene/CanisterScene';
import type { CanisterSettings } from './scene/canisterApp';
import QRFlood from './flood/QRFlood';
import SystemDirectory from './probe/SystemDirectory';
import { collectAsync, collectCurated } from './probe/collectors';
import { deriveCanisterVariant } from './probe/variant';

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
    width: 1,
    height: 1,
    length: 1,
    exteriorColor: '#14251e',
    interiorColor: '#18d94f',
    lightColor: '#46ff9b',
    glassShape: 'round',
  });
  const [variant, setVariant] = useState(() => deriveCanisterVariant(collectCurated()));
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const curated = collectCurated();
    collectAsync().then((asyncGroups) => {
      if (!active) return;
      const asyncGroup = {
        id: 'async-variant-input',
        title: 'ASYNC VARIANT INPUT',
        rows: Object.entries(asyncGroups).flatMap(([group, rows]) =>
          rows.map((item) => ({ label: `${group}.${item.label}`, value: item.value }))),
      };
      setVariant(deriveCanisterVariant([...curated, asyncGroup]));
    });
    return () => { active = false; };
  }, []);

  const handleBreak = () => {
    setPhase((current) => (current === 'idle' ? 'breaking' : current));
    timer.current = window.setTimeout(() => setPhase('flood'), 450);
  };

  return (
    <ErrorBoundary>
      <div className="app">
        <div className="stage">
          {phase !== 'flood' && (
            <CanisterScene
              key={`${variant.seed}-${settings.glassShape}`}
              onBreak={handleBreak}
              settings={settings}
              variant={variant}
            />
          )}
        </div>
        {phase !== 'flood' && (
          <section className="model-panel" aria-label="Canister model controls">
            <div className="model-panel-title">FORM://MATERIAL</div>
            <label>
              <span>LENGTH / DEPTH <b>{settings.length.toFixed(2)}</b></span>
              <input type="range" min="0.7" max="1.35" step="0.01" value={settings.length}
                onChange={(event) => setSettings((current) => ({ ...current, length: Number(event.target.value) }))} />
            </label>
            <label>
              <span>WIDTH <b>{settings.width.toFixed(2)}</b></span>
              <input type="range" min="0.7" max="1.35" step="0.01" value={settings.width}
                onChange={(event) => setSettings((current) => ({ ...current, width: Number(event.target.value) }))} />
            </label>
            <label>
              <span>HEIGHT <b>{settings.height.toFixed(2)}</b></span>
              <input type="range" min="0.7" max="1.35" step="0.01" value={settings.height}
                onChange={(event) => setSettings((current) => ({ ...current, height: Number(event.target.value) }))} />
            </label>
            <label className="model-select-row">
              <span>GLASS SHAPE</span>
              <select value={settings.glassShape}
                onChange={(event) => setSettings((current) => ({ ...current, glassShape: event.target.value as CanisterSettings['glassShape'] }))}>
                <option value="round">ROUND</option>
                <option value="square">SQUARE</option>
                <option value="triangle">TRIANGLE</option>
                <option value="hex">HEXAGON</option>
              </select>
            </label>
            <div className="model-colors">
              <label><span>EXTERIOR</span><input type="color" value={settings.exteriorColor} onChange={(event) => setSettings((current) => ({ ...current, exteriorColor: event.target.value }))} /></label>
              <label><span>INTERIOR</span><input type="color" value={settings.interiorColor} onChange={(event) => setSettings((current) => ({ ...current, interiorColor: event.target.value }))} /></label>
              <label><span>LIGHT</span><input type="color" value={settings.lightColor} onChange={(event) => setSettings((current) => ({ ...current, lightColor: event.target.value }))} /></label>
            </div>
          </section>
        )}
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

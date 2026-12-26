import { useEffect, useRef, useState } from 'react';
import { createCanisterApp, type CanisterApp, type CanisterSettings } from './canisterApp';
import type { CanisterVariant } from '../probe/variant';
import referenceUrl from '../assets/canister.png';

interface CanisterSceneProps {
  onBreak: () => void;
  settings?: CanisterSettings;
  variant: CanisterVariant;
}

const DEFAULT_SETTINGS: CanisterSettings = {
  holdSensitivity: 1,
  orbitSensitivity: 1,
  width: 1,
  height: 1,
  length: 1,
  exteriorColor: '#14251e',
  interiorColor: '#18d94f',
  lightColor: '#46ff9b',
  glassShape: 'round',
};

/**
 * Thin React wrapper around the WebGL2 canister scene.
 * Press "I" to toggle a reference-image overlay for visual comparison.
 */
export default function CanisterScene({ onBreak, settings = DEFAULT_SETTINGS, variant }: CanisterSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const appRef = useRef<CanisterApp | null>(null);
  const onBreakRef = useRef(onBreak);
  const settingsRef = useRef(settings);
  onBreakRef.current = onBreak;
  settingsRef.current = settings;

  const [showRef, setShowRef] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const app = createCanisterApp(canvas, () => onBreakRef.current(), settingsRef.current, variant);
    appRef.current = app;
    return () => {
      app.dispose();
      appRef.current = null;
    };
  }, [variant]);

  useEffect(() => {
    appRef.current?.setSettings(settings);
  }, [settings]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'i' || e.key === 'I') {
        setShowRef((s) => !s);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="canister-canvas" />
      {showRef && <img src={referenceUrl} className="ref-overlay" alt="reference canister" />}
    </>
  );
}

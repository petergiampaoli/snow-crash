import { useEffect, useRef, useState } from 'react';
import { createCanisterApp } from './canisterApp';
import referenceUrl from '../assets/canister.png';

interface CanisterSceneProps {
  onBreak: () => void;
}

/**
 * Thin React wrapper around the WebGL2 canister scene.
 * Press "I" to toggle a reference-image overlay for visual comparison.
 */
export default function CanisterScene({ onBreak }: CanisterSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onBreakRef = useRef(onBreak);
  onBreakRef.current = onBreak;

  const [showRef, setShowRef] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const app = createCanisterApp(canvas, () => onBreakRef.current());
    return () => app.dispose();
  }, []);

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

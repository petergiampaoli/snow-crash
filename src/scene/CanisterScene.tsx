import { useEffect, useRef, useState } from 'react';
import { createCanisterApp } from './canisterApp';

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
  const [refUrl, setRefUrl] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const app = createCanisterApp(canvas, () => onBreakRef.current());
    return () => app.dispose();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'i' || e.key === 'I') {
        setShowRef((s) => {
          const next = !s;
          if (next && !refUrl) {
            import('../assets/canister.png').then((m) => setRefUrl(m.default));
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [refUrl]);

  return (
    <>
      <canvas ref={canvasRef} className="canister-canvas" />
      {showRef && refUrl && (
        <img src={refUrl} className="ref-overlay" alt="reference canister" />
      )}
    </>
  );
}

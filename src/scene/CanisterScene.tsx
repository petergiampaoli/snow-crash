import { useEffect, useRef } from 'react';
import { createCanisterApp } from './canisterApp';

interface CanisterSceneProps {
  onBreak: () => void;
}

/** Thin React wrapper around the WebGL2 canister scene. */
export default function CanisterScene({ onBreak }: CanisterSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onBreakRef = useRef(onBreak);
  onBreakRef.current = onBreak;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const app = createCanisterApp(canvas, () => onBreakRef.current());
    return () => app.dispose();
  }, []);

  return <canvas ref={canvasRef} className="canister-canvas" />;
}

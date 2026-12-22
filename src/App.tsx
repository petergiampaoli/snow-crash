import { useEffect, useRef, useState } from 'react';
import type { Phase } from './state';
import CanisterScene from './scene/CanisterScene';
import QRFlood from './flood/QRFlood';

export default function App() {
  const [phase, setPhase] = useState<Phase>('idle');
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const handleBreak = () => {
    setPhase((p) => (p === 'idle' ? 'breaking' : p));
    timer.current = window.setTimeout(() => setPhase('flood'), 1700);
  };

  return (
    <div className="app">
      <div className="stage">
        {phase !== 'flood' && <CanisterScene onBreak={handleBreak} />}
      </div>
      {phase === 'idle' && (
        <div className="try-me" aria-hidden="true">
          TRY ME
        </div>
      )}
      {phase === 'flood' && <QRFlood />}
      <div className="vignette" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
    </div>
  );
}

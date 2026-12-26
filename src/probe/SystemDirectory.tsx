import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  collectAsync,
  collectCurated,
  collectFullDump,
  type ProbeGroup,
  type ProbeRow,
} from './collectors';

function mergeAsync(groups: ProbeGroup[], asyncRows: Record<string, ProbeRow[]>): ProbeGroup[] {
  return groups.map((group) => {
    const additions = asyncRows[group.id];
    if (!additions) return group;
    const values = new Map(additions.map((item) => [item.label, item.value]));
    return {
      ...group,
      rows: group.rows.map((item) => values.has(item.label)
        ? { ...item, value: values.get(item.label) ?? item.value }
        : item),
    };
  });
}

export default function SystemDirectory() {
  const [visible, setVisible] = useState(true);
  const [fullDump, setFullDump] = useState(false);
  const [fullGroups, setFullGroups] = useState<ProbeGroup[] | null>(null);
  const [loadingFull, setLoadingFull] = useState(false);
  const [groups, setGroups] = useState<ProbeGroup[]>(() => collectCurated());
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let active = true;
    collectAsync().then((result) => {
      if (active) setGroups((current) => mergeAsync(current, result));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return;
      if (event.key.toLowerCase() === 'd') {
        event.preventDefault();
        setVisible((current) => !current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      setPosition({ x: event.clientX - drag.dx, y: event.clientY - drag.dy });
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    setPosition({ x: rect.left, y: rect.top });
    dragRef.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    event.preventDefault();
  };

  const toggleFullDump = () => {
    const next = !fullDump;
    setFullDump(next);
    if (next && !fullGroups) {
      setLoadingFull(true);
      collectFullDump()
        .then((result) => setFullGroups(result))
        .finally(() => setLoadingFull(false));
    }
  };

  if (!visible) return null;

  const shownGroups = fullDump ? fullGroups : groups;
  const style = position
    ? { left: `${position.x}px`, top: `${position.y}px`, right: 'auto' }
    : undefined;

  return (
    <aside ref={panelRef} className="system-directory" style={style} aria-label="Local browser data directory">
      <div className="directory-titlebar" onPointerDown={startDrag}>
        <span className="directory-dot" />
        <span className="directory-title">SYS://CACHE</span>
        <span className="directory-state">LOCAL</span>
      </div>
      <div className="directory-toolbar">
        <span>{fullDump ? 'FULL DUMP' : 'CURATED INDEX'}</span>
        <button type="button" onClick={toggleFullDump}>
          {fullDump ? 'CURATED' : 'FULL DUMP'}
        </button>
      </div>
      <div className="directory-body">
        {fullDump && !fullGroups && loadingFull && (
          <div className="directory-loading">ENUMERATING LOCAL SURFACES…</div>
        )}
        {(shownGroups ?? []).map((group) => {
          const isCollapsed = collapsed[group.id] ?? false;
          return (
            <section className="directory-group" key={group.id}>
              <button
                type="button"
                className="directory-group-title"
                onClick={() => setCollapsed((current) => ({ ...current, [group.id]: !isCollapsed }))}
              >
                <span>{isCollapsed ? '▸' : '▾'} {group.title}</span>
                <span>{group.rows.length}</span>
              </button>
              {!isCollapsed && (
                <div className="directory-rows">
                  {group.rows.map((item, index) => (
                    <div className="directory-row" key={`${item.label}-${index}`}>
                      <span className="directory-label">{item.label}</span>
                      <span className="directory-value" title={item.value}>{item.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      <div className="directory-footer">
        <span>READ-ONLY // SAME-ORIGIN // NO NETWORK</span>
        <span>PRESS D TO HIDE</span>
      </div>
    </aside>
  );
}

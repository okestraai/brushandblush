import { Maximize, Minus, Plus, ScanSearch } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from 'react';
import { cn } from '../utils/cn';
import { IconButton } from './IconButton';

/**
 * ImageCompare: two images side by side with synced zoom and pan. Admin review queue side-by-side zoom
 * (ADM-3: master vs coloured example), upload moderation (photo vs generated outline) and the custom flow's
 * "compare versions" on desktop.
 *
 * Keyboard (when the viewer has focus): + / − zoom, 0 fit, arrow keys pan. Wheel zooms, drag pans.
 * Zoom level is announced politely ("Zoom 200%").
 *
 * Spec: docs/design/admin.md §2.3, flows/custom.md §11.
 */
export interface ImageCompareSide {
  src: string;
  alt: string;
  label: string;
}

export interface ImageCompareProps {
  left: ImageCompareSide;
  right: ImageCompareSide;
  /** Accessible name for the viewer region. */
  label?: string;
  minZoom?: number;
  maxZoom?: number;
  /** Rendered over both panes (e.g. check-flag boxes), receives the current zoom. */
  overlay?: (side: 'left' | 'right', zoom: number) => ReactNode;
  className?: string;
  /** Pane height, e.g. 'h-80'. */
  heightClass?: string;
}

const STEP = 1.25;

export function ImageCompare({ left, right, label = 'Compare images', minZoom = 1, maxZoom = 8, overlay, className, heightClass = 'h-80' }: ImageCompareProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  const clampZoom = (z: number) => Math.min(maxZoom, Math.max(minZoom, Math.round(z * 100) / 100));
  const zoomTo = (z: number) => {
    const next = clampZoom(z);
    setZoom(next);
    if (next === 1) setPan({ x: 0, y: 0 });
  };
  const fit = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const onKey = (e: KeyboardEvent) => {
    const k = e.key;
    const by = 40;
    if (k === '+' || k === '=') zoomTo(zoom * STEP);
    else if (k === '-' || k === '_') zoomTo(zoom / STEP);
    else if (k === '0') fit();
    else if (k === 'ArrowLeft') setPan((p) => ({ ...p, x: p.x + by }));
    else if (k === 'ArrowRight') setPan((p) => ({ ...p, x: p.x - by }));
    else if (k === 'ArrowUp') setPan((p) => ({ ...p, y: p.y + by }));
    else if (k === 'ArrowDown') setPan((p) => ({ ...p, y: p.y - by }));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 1) return;
    zoomTo(e.deltaY < 0 ? zoom * STEP : zoom / STEP);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (zoom === 1) return;
    drag.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (drag.current) setPan({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
  };
  const endDrag = () => {
    drag.current = null;
  };

  const transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  const pane = (side: 'left' | 'right', img: ImageCompareSide) => (
    <figure className="min-w-0">
      <div className={cn('relative overflow-hidden rounded-card border border-line bg-surface-2', heightClass, zoom > 1 ? 'cursor-grab' : 'cursor-zoom-in')}>
        <img
          src={img.src}
          alt={img.alt}
          draggable={false}
          data-testid={`compare-${side}`}
          className="h-full w-full select-none object-contain transition-transform duration-fast motion-reduce:transition-none"
          style={{ transform, transformOrigin: 'center' }}
        />
        {overlay && <div className="pointer-events-none absolute inset-0" style={{ transform }}>{overlay(side, zoom)}</div>}
      </div>
      <figcaption className="mt-1 text-small text-ink-muted">{img.label}</figcaption>
    </figure>
  );

  return (
    <div className={className}>
      <div className="mb-2 flex items-center gap-1">
        <IconButton size="sm" label="Zoom out" icon={<Minus />} onClick={() => zoomTo(zoom / STEP)} disabled={zoom <= minZoom} />
        <IconButton size="sm" label="Zoom in" icon={<Plus />} onClick={() => zoomTo(zoom * STEP)} disabled={zoom >= maxZoom} />
        <IconButton size="sm" label="Fit to view" icon={<Maximize />} onClick={fit} />
        <IconButton size="sm" label="Zoom to 200%" icon={<ScanSearch />} onClick={() => zoomTo(2)} />
        <span aria-live="polite" className="ml-2 text-small tabular-nums text-ink-muted">
          Zoom {Math.round(zoom * 100)}%
        </span>
      </div>
      <div
        role="group"
        aria-label={`${label}. Plus and minus to zoom, 0 to fit, arrow keys to pan.`}
        tabIndex={0}
        onKeyDown={onKey}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="grid grid-cols-2 gap-3 rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
      >
        {pane('left', left)}
        {pane('right', right)}
      </div>
    </div>
  );
}

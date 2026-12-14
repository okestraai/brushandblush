import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Check, X } from 'lucide-react';
import { CUSTOM_FRAME, type CropRect, type CustomOrientation, type PrintableSize } from '@bb/contracts';
import { Button, Card, OptionCard, OptionGroup } from '@bb/ui';
import { customApi } from './api';

export interface CropValue {
  rect: CropRect;
  orientation: CustomOrientation;
}

/** Largest frame of the orientation's ratio inside the photo, shrunk by `zoom`, centred on (cx, cy). */
function frameRect(widthPx: number, heightPx: number, orientation: CustomOrientation, zoom: number, cx: number, cy: number): CropRect {
  const f = CUSTOM_FRAME[orientation];
  const photo = widthPx / heightPx;
  const frame = f.w / f.h;
  let w = 1;
  let h = 1;
  if (photo > frame) w = frame / photo;
  else h = photo / frame;
  w /= zoom;
  h /= zoom;
  const x = Math.min(Math.max(cx - w / 2, 0), 1 - w);
  const y = Math.min(Math.max(cy - h / 2, 0), 1 - h);
  return { x, y, w, h };
}

/**
 * Step 6 (flows/custom.md §8, §14): drag the frame or use arrows (Shift = bigger steps), +/− or the slider to zoom,
 * Reset, and "Use the whole photo". Sizes the crop can print come from the API (CUS-2), live.
 */
export function CropStep(props: {
  uploadId: string;
  imageUrl: string;
  widthPx: number;
  heightPx: number;
  manyFaces: boolean;
  initialSizes: PrintableSize[];
  onNext: (v: CropValue) => void;
  onAnother: () => void;
}) {
  const { widthPx, heightPx } = props;
  const [orientation, setOrientation] = useState<CustomOrientation>(widthPx > heightPx ? 'landscape' : 'portrait');
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: 0.5, y: 0.5 });
  const [sizes, setSizes] = useState<PrintableSize[]>(props.initialSizes);
  const [loaded, setLoaded] = useState<'loading' | 'ok' | 'error'>('loading');
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; cx: number; cy: number } | null>(null);
  const rect = useMemo(() => frameRect(widthPx, heightPx, orientation, zoom, center.x, center.y), [widthPx, heightPx, orientation, zoom, center]);

  useEffect(() => {
    const t = setTimeout(() => {
      customApi.cropCheck(props.uploadId, rect, orientation).then((r) => setSizes(r.printableSizes), () => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [props.uploadId, rect, orientation]);

  const move = (dx: number, dy: number) => setCenter((c) => ({ x: Math.min(Math.max(c.x + dx, 0), 1), y: Math.min(Math.max(c.y + dy, 0), 1) }));
  const reset = () => {
    setZoom(1);
    setCenter({ x: 0.5, y: 0.5 });
  };

  const onKey = (e: KeyboardEvent) => {
    const el = box.current;
    if (!el) return;
    const step = (e.shiftKey ? 50 : 10) / el.clientWidth;
    const map: Record<string, () => void> = {
      ArrowLeft: () => move(-step, 0),
      ArrowRight: () => move(step, 0),
      ArrowUp: () => move(0, -step * (el.clientWidth / el.clientHeight)),
      ArrowDown: () => move(0, step * (el.clientWidth / el.clientHeight)),
      '+': () => setZoom((z) => Math.min(z + 0.1, 3)),
      '=': () => setZoom((z) => Math.min(z + 0.1, 3)),
      '-': () => setZoom((z) => Math.max(z - 0.1, 1)),
    };
    if (map[e.key]) {
      e.preventDefault();
      map[e.key]();
    }
  };

  const onDown = (e: PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2 };
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    const el = box.current;
    if (!d || !el) return;
    setCenter({ x: Math.min(Math.max(d.cx + (e.clientX - d.px) / el.clientWidth, 0), 1), y: Math.min(Math.max(d.cy + (e.clientY - d.py) / el.clientHeight, 0), 1) });
  };

  const ok = sizes.filter((s) => s.printable);
  const notOk = sizes.filter((s) => !s.printable);
  const summary = ok.length ? `This crop prints sharply up to ${ok[ok.length - 1].label}.` : 'This crop is too small to print. Zoom out a little.';

  return (
    <section className="space-y-4" aria-labelledby="crop-h">
      <h1 id="crop-h" className="font-display text-h1 font-normal text-balance">
        Crop your photo
      </h1>
      {props.manyFaces && (
        <Card tone="highlight" padding="sm">
          Lots of faces! Small faces get simplified. 11×14 or larger keeps the most detail.
        </Card>
      )}
      <OptionGroup legend="Orientation" hideLegend layout="row" value={orientation} onChange={(v) => setOrientation(v as CustomOrientation)}>
        <OptionCard value="portrait" title="Portrait" />
        <OptionCard value="landscape" title="Landscape" />
      </OptionGroup>

      <div ref={box} className="relative mx-auto w-full max-w-lg select-none overflow-hidden rounded-image bg-surface-2 shadow-hairline" style={{ aspectRatio: `${widthPx} / ${heightPx}` }}>
        {loaded !== 'error' && <img src={props.imageUrl} alt="" draggable={false} className="h-full w-full object-cover" onLoad={() => setLoaded('ok')} onError={() => setLoaded('error')} />}
        {loaded === 'error' && <p className="absolute inset-0 flex items-center justify-center p-4 text-center">Couldn't load your photo. Try again.</p>}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Crop frame. Arrow keys move it, plus and minus zoom."
          aria-valuemin={1}
          aria-valuemax={3}
          aria-valuenow={Math.round(zoom * 10) / 10}
          aria-valuetext={`Zoom ${zoom.toFixed(1)} times`}
          onKeyDown={onKey}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          className="absolute cursor-move border-2 border-surface shadow-[0_0_0_9999px_rgb(28_16_32_/0.45)] outline-none ring-primary focus-visible:ring-4"
          style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%`, boxShadow: '0 0 0 9999px rgba(42,31,45,.55)' }}
        />
      </div>

      <label className="flex items-center gap-3 text-small">
        Zoom
        <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1" />
      </label>
      <div className="flex gap-3 text-small">
        <button type="button" className="font-medium underline underline-offset-4 hover:text-primary" onClick={reset}>
          Reset crop
        </button>
        <button type="button" className="font-medium underline underline-offset-4 hover:text-primary" onClick={reset}>
          Use the whole photo
        </button>
      </div>

      <div aria-live="polite" className="space-y-1">
        <p className="font-medium">{summary}</p>
        {ok.length > 0 && notOk.length > 0 && <p className="text-small text-ink-muted">{notOk.map((s) => s.label).join(', ')} needs a larger photo.</p>}
        <ul className="flex flex-wrap gap-2 text-small">
          {sizes.map((s) => (
            <li key={s.id} className="flex items-center gap-1 rounded-tag bg-surface-2 px-2 py-1">
              {s.label} {s.printable ? <Check aria-label="prints sharply" className="h-4 w-4 text-success" /> : <X aria-label="too small" className="h-4 w-4" />}
            </li>
          ))}
        </ul>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <Button fullWidth size="lg" disabled={!ok.length} onClick={() => props.onNext({ rect, orientation })}>
          Next: choose a style
        </Button>
        <Button fullWidth variant="secondary" className="mt-2" onClick={props.onAnother}>
          Choose another photo
        </Button>
      </div>
    </section>
  );
}

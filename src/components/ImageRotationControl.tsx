import { RotateCcw, RotateCw } from 'lucide-react';
import { normalizeRotation, splitRotation } from '../utils/imageCover';

/**
 * Rotation for a photo inside its frame: quarter turns with buttons, fine straightening with a
 * ±44.5° slider (much easier to hit on a phone than a ±180° slider). The frame always stays
 * covered because the renderer zooms in as much as the angle needs.
 */
export function ImageRotationControl({ rotation, onChange, accent = '#FF6B1A', compact = false }: {
  rotation: number;
  onChange: (degrees: number) => void;
  accent?: string;
  compact?: boolean;
}) {
  const { quarter, fine } = splitRotation(rotation || 0);
  const set = (degrees: number) => onChange(normalizeRotation(Math.round(degrees * 2) / 2));
  const button = `${compact ? 'w-10 h-10 sm:w-8 sm:h-8' : 'w-10 h-10'} shrink-0 grid place-items-center rounded-lg bg-white/10 hover:bg-white/20 text-white active:scale-95 cursor-pointer`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-white/70">
        <span>Döndür</span>
        <span className="flex items-center gap-2">
          <span className="font-mono font-bold" style={{ color: accent }}>{normalizeRotation(rotation || 0).toFixed(rotation % 1 ? 1 : 0)}°</span>
          {(rotation || 0) !== 0 && (
            <button type="button" onClick={() => onChange(0)} className="px-2 py-1 rounded-md text-[11px] text-white/60 hover:text-white hover:bg-white/10 cursor-pointer">Sıfırla</button>
          )}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={button} aria-label="90° sola döndür" title="90° sola" onClick={() => set(quarter - 90 + fine)}>
          <RotateCcw size={15} />
        </button>
        <input
          type="range"
          min={-44.5}
          max={44.5}
          step={0.5}
          value={fine}
          aria-label="Açıyı ince ayarla"
          onChange={event => set(quarter + Number(event.target.value))}
          onDoubleClick={() => set(quarter)}
          className="flex-1 min-w-0 cursor-pointer"
          style={{ accentColor: accent }}
        />
        <button type="button" className={button} aria-label="90° sağa döndür" title="90° sağa" onClick={() => set(quarter + 90 + fine)}>
          <RotateCw size={15} />
        </button>
      </div>
    </div>
  );
}

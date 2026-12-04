import { useEffect, useRef } from 'react';
import { DesignTemplate, GraphicData } from '../types';
import { renderTemplateToCanvas } from '../canvasRenderer';

// Render at the displayed size times the screen density (capped) so thumbnails stay sharp on retina screens.
const defaultRenderWidth = () => Math.round(300 * Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2));

export function TemplateThumbnail({template, data, renderWidth}: {template: DesignTemplate; data?: GraphicData; renderWidth?: number}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    let cancelled = false;
    const draft = document.createElement('canvas');
    renderTemplateToCanvas(draft, template, data?.dynamicTexts || {}, data?.dynamicImages || {}, {scale: (renderWidth || defaultRenderWidth()) / template.width, paletteOverrides: data?.paletteOverrides, hiddenElements: data?.hiddenElements})
      .then(() => { if (!cancelled) { target.width = draft.width; target.height = draft.height; target.getContext('2d')?.drawImage(draft, 0, 0); } })
      .catch(console.error);
    return () => { cancelled = true; };
  }, [template, data, renderWidth]);
  return <div className="template-thumbnail"><canvas ref={ref} aria-label={`${template.name} önizlemesi`}/></div>;
}

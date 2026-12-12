import React, { useEffect, useState } from 'react';
import { IMAGE_MANIFEST, ImageOptimizationEntry } from '../data/imageManifest';

// In-memory cache of full-resolution URLs already loaded in this browser session
const loadedFullUrls = new Set<string>();
const inFlightPreloads = new Set<string>();

function normalizeLookupKey(src: string): string {
  if (!src) return '';
  if (src.startsWith('http://') || src.startsWith('https://')) {
    try {
      const url = new URL(src);
      return url.pathname;
    } catch {
      return src;
    }
  }
  return src.split('?')[0];
}

export function getImageOptimization(src?: string): ImageOptimizationEntry | undefined {
  if (!src) return undefined;
  return IMAGE_MANIFEST[normalizeLookupKey(src)];
}

/**
 * Warms up the full-resolution HD image in the browser cache (e.g. on card hover/touch)
 * so opening a product detail modal displays HD quality instantaneously without reloading.
 */
export function preloadFullImage(src?: string): void {
  if (!src || typeof window === 'undefined') return;
  if (loadedFullUrls.has(src) || inFlightPreloads.has(src)) return;
  inFlightPreloads.add(src);
  const img = new window.Image();
  img.decoding = 'async';
  img.onload = () => {
    loadedFullUrls.add(src);
    inFlightPreloads.delete(src);
  };
  img.onerror = () => {
    inFlightPreloads.delete(src);
  };
  img.src = src;
}

export interface ProgressiveImageProps {
  src: string;
  alt: string;
  /**
   * - "card": loads lightweight WebP thumbnail (~8-18 KB) with instant 0ms blurred LQIP preview.
   * - "full": immediately shows the cached thumbnail/LQIP preview while smoothly upgrading to full HD original.
   */
  mode?: 'card' | 'full';
  /** Mark above-the-fold images (e.g., hero or first visible cards) for eager high-priority loading */
  priority?: boolean;
  /** Container classes (width/height/positioning) */
  wrapperClassName?: string;
  /** Classes applied directly to the rendered <img> elements */
  imgClassName?: string;
  /** Optional click handler */
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

export const ProgressiveImage: React.FC<ProgressiveImageProps> = ({
  src,
  alt,
  mode = 'card',
  priority = false,
  wrapperClassName = 'w-full h-full',
  imgClassName = 'w-full h-full object-cover',
  onClick,
}) => {
  const opt = getImageOptimization(src);
  const cardSrc = opt?.thumb || src;
  const lqipSrc = opt?.lqip;

  // Target image to reveal cleanly on top
  const targetSrc = mode === 'card' ? cardSrc : src;
  const previewSrc = mode === 'full' ? cardSrc : lqipSrc;
  const isDistinctUpgrade = Boolean(previewSrc && previewSrc !== targetSrc);

  const [targetLoaded, setTargetLoaded] = useState<boolean>(() =>
    mode === 'full' ? loadedFullUrls.has(targetSrc) : false
  );
  const [thumbLoaded, setThumbLoaded] = useState<boolean>(false);
  const [targetFailed, setTargetFailed] = useState<boolean>(false);

  // Reset state cleanly when switching gallery images inside the modal
  useEffect(() => {
    setTargetFailed(false);
    setTargetLoaded(mode === 'full' ? loadedFullUrls.has(targetSrc) : false);
    setThumbLoaded(false);
  }, [targetSrc, mode]);

  // If the WebP thumbnail fails for any reason in card mode, fall back cleanly to original src
  const effectiveTargetSrc = targetFailed && mode === 'card' ? src : targetSrc;

  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden bg-[#FBEFF3] ${wrapperClassName}`}
    >
      {/* Layer 1: Instant 0ms ultra-low-res blurred placeholder (embedded data URI) */}
      {lqipSrc && !targetLoaded && (
        <img
          src={lqipSrc}
          alt=""
          aria-hidden="true"
          decoding="sync"
          className={`absolute inset-0 pointer-events-none select-none blur-md scale-110 transition-opacity duration-300 ${imgClassName} ${
            mode === 'full' && thumbLoaded ? 'opacity-0' : 'opacity-100'
          }`}
        />
      )}

      {/* Layer 2 (Full mode only): Already-cached fast WebP thumbnail shown immediately while HD downloads */}
      {mode === 'full' && isDistinctUpgrade && previewSrc && !targetLoaded && (
        <img
          src={previewSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          onLoad={() => setThumbLoaded(true)}
          className={`absolute inset-0 pointer-events-none select-none transition-opacity duration-200 ${imgClassName} ${
            thumbLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Layer 3: Target image (lightweight WebP in card mode, full crisp HD original in full mode) */}
      <img
        key={effectiveTargetSrc}
        src={effectiveTargetSrc}
        alt={alt}
        loading={priority || mode === 'full' ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        onLoad={() => {
          if (mode === 'full') loadedFullUrls.add(targetSrc);
          setTargetLoaded(true);
        }}
        onError={() => {
          if (mode === 'card' && !targetFailed && targetSrc !== src) {
            setTargetFailed(true);
          } else {
            setTargetLoaded(true);
          }
        }}
        className={`relative z-10 transition-opacity duration-300 ease-out ${imgClassName} ${
          targetLoaded || !previewSrc ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};

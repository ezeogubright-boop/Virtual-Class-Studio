// components/FloatingCtaGallery.tsx
'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';

export interface FloatingCtaImage {
  src: string;
  alt?: string;
}

export interface GalleryEaseConfig {
  type?: string;
  duration?: number;
  delay?: number;
  ease?: string | [number, number, number, number];
}

export interface GalleryPhaseConfig {
  style?: 'inToOut' | 'outToIn';
  ease?: GalleryEaseConfig;
  fadeOut?: number;
}

export interface FloatingCtaGalleryProps {
  images: Array<string | FloatingCtaImage>;
  background?: string;
  imageScale?: number;
  blankArea?: number;
  crowdDensity?: number;
  crowdDelay?: number;
  type?: 'straight' | 'spiral';
  direction?: 'both' | 'clockwise' | 'anticlockwise';
  appear?: GalleryPhaseConfig;
  disappear?: GalleryPhaseConfig;
  showDotGrid?: boolean;
  className?: string;
}

const ZONES = [
  { cx: 18, cy: 18 },
  { cx: 82, cy: 18 },
  { cx: 18, cy: 82 },
  { cx: 82, cy: 82 },
  { cx: 32, cy: 14 },
  { cx: 50, cy: 12 },
  { cx: 68, cy: 14 },
  { cx: 32, cy: 86 },
  { cx: 50, cy: 88 },
  { cx: 68, cy: 86 },
  { cx: 14, cy: 35 },
  { cx: 14, cy: 55 },
  { cx: 14, cy: 72 },
  { cx: 86, cy: 35 },
  { cx: 86, cy: 55 },
  { cx: 86, cy: 72 },
  { cx: 28, cy: 28 },
  { cx: 72, cy: 28 },
  { cx: 28, cy: 72 },
  { cx: 72, cy: 72 },
  { cx: 42, cy: 16 },
  { cx: 58, cy: 16 },
  { cx: 42, cy: 84 },
  { cx: 58, cy: 84 },
  { cx: 16, cy: 45 },
  { cx: 84, cy: 45 },
];

// Balanced square & gentle portrait frame proportions suited to portrait tiles
const ASPECT_RATIOS = [
  { w: 180, h: 180 },
  { w: 220, h: 220 },
  { w: 256, h: 256 },
  { w: 196, h: 224 },
  { w: 224, h: 196 },
  { w: 205, h: 205 },
];

const SPIRAL_PATHS = Array.from({ length: 20 }, (_, idx) => ({
  startAngle: (idx / 20) * Math.PI * 2 + 0.17,
  spinDir: idx % 2 === 0 ? 1 : -1,
  turns: 1.2 + ((idx * 37) % 10) * 0.08,
}));

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function framerEaseToGsap(ease?: string | [number, number, number, number]): string {
  if (!ease || ease === 'linear') return 'none';
  if (Array.isArray(ease)) {
    return `cubic-bezier(${ease[0]},${ease[1]},${ease[2]},${ease[3]})`;
  }
  const map: Record<string, string> = {
    easeIn: 'power2.in',
    easeOut: 'power2.out',
    easeInOut: 'power2.inOut',
    circIn: 'circ.in',
    circOut: 'circ.out',
    circInOut: 'circ.inOut',
    backIn: 'back.in',
    backOut: 'back.out',
    backInOut: 'back.inOut',
    anticipate: 'back.inOut(1.7)',
    bounceIn: 'bounce.in',
    bounceOut: 'bounce.out',
  };
  return map[ease] ?? 'power2.out';
}

function extractUrl(item: string | FloatingCtaImage): string | null {
  if (!item) return null;
  if (typeof item === 'string') return item.trim() || null;
  if (typeof item === 'object' && typeof item.src === 'string') {
    return item.src.trim() || null;
  }
  return null;
}

export function FloatingCtaGallery({
  images,
  background = 'transparent',
  imageScale = 2.6,
  blankArea = 52,
  crowdDensity = 9,
  crowdDelay = 0,
  type = 'straight',
  direction = 'clockwise',
  appear = {
    style: 'outToIn',
    ease: { type: 'tween', duration: 2, delay: 2, ease: 'easeInOut' },
  },
  disappear = {
    style: 'outToIn',
    ease: { type: 'tween', duration: 1, ease: 'easeInOut' },
    fadeOut: 100,
  },
  showDotGrid = true,
  className = '',
}: FloatingCtaGalleryProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoneIdxRef = useRef(0);
  const zIndexRef = useRef(1);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pausedRef = useRef(false);
  const inViewportRef = useRef(true);
  const recentImgsRef = useRef<string[]>([]);
  const activeTimelinesRef = useRef<Set<gsap.core.Timeline>>(new Set());

  const imagePoolRef = useRef<string[]>([]);
  const backgroundRef = useRef(background);
  const imageScaleRef = useRef(imageScale);
  const blankAreaRef = useRef(blankArea);
  const crowdDensityRef = useRef(crowdDensity);
  const crowdDelayRef = useRef(crowdDelay);
  const typeRef = useRef(type);
  const dirRef = useRef(direction);
  const appearRef = useRef(appear);
  const disappearRef = useRef(disappear);

  const normalizedUrls = images.map(extractUrl).filter((u): u is string => Boolean(u));

  useEffect(() => {
    imagePoolRef.current = normalizedUrls;
    backgroundRef.current = background;
    imageScaleRef.current = imageScale;
    blankAreaRef.current = blankArea;
    crowdDensityRef.current = crowdDensity;
    crowdDelayRef.current = crowdDelay;
    typeRef.current = type;
    dirRef.current = direction;
    appearRef.current = appear;
    disappearRef.current = disappear;
  }, [
    normalizedUrls,
    background,
    imageScale,
    blankArea,
    crowdDensity,
    crowdDelay,
    type,
    direction,
    appear,
    disappear,
  ]);

  useEffect(() => {
    recentImgsRef.current = [];
    normalizedUrls.forEach((src) => {
      const img = new window.Image();
      img.src = src;
    });
  }, [normalizedUrls.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof window === 'undefined') return;

    // Respect reduced motion preference
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    imagePoolRef.current = normalizedUrls;

    function getUniqueImage(): string | null {
      const pool = imagePoolRef.current;
      if (pool.length === 0) return null;
      const recent = recentImgsRef.current;
      let available = pool.filter((img) => !recent.includes(img));
      if (available.length === 0) {
        recentImgsRef.current = [];
        available = pool;
      }
      const selected = pick(available);
      recentImgsRef.current.push(selected);
      if (recentImgsRef.current.length > Math.max(2, pool.length - 1)) {
        recentImgsRef.current.shift();
      }
      return selected;
    }

    const activeTimelines = activeTimelinesRef.current;

    function clearAllTiles() {
      activeTimelines.forEach((tl) => tl.kill());
      activeTimelines.clear();
      container?.querySelectorAll('[data-cta-tile]').forEach((el) => el.remove());
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        pausedRef.current = true;
        activeTimelines.forEach((tl) => tl.pause());
        clearAllTiles();
      } else {
        pausedRef.current = false;
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          inViewportRef.current = Boolean(entry?.isIntersecting);
          if (entry?.isIntersecting) {
            activeTimelines.forEach((tl) => tl.resume());
          } else {
            activeTimelines.forEach((tl) => tl.pause());
          }
        },
        { threshold: 0.05 }
      );
      observer.observe(container);
    }

    function spawnTile(initialProgress = 0) {
      if (pausedRef.current || !inViewportRef.current) return;
      const host = containerRef.current;
      if (!host) return;

      const imgSrc = getUniqueImage();
      if (!imgSrc) return;

      const zone = ZONES[zoneIdxRef.current % ZONES.length];
      zoneIdxRef.current++;

      const shape = pick(ASPECT_RATIOS);
      const containerW = host.offsetWidth || 1080;
      const containerH = host.offsetHeight || 720;

      // Map slider 1..20 → 0.125x..5.0x
      const userScale = 0.125 + ((imageScaleRef.current - 1) / 19) * 4.875;
      const maxByWidth = containerW / shape.w;
      const maxByHeight = containerH / shape.h;
      const effectiveScale = Math.min(userScale, maxByWidth, maxByHeight);
      const tileW = Math.round(shape.w * effectiveScale);
      const tileH = Math.round(shape.h * effectiveScale);

      const s0 = rand(0.15, 0.4);
      const s2 = rand(0.75, 1.08);
      const s3 = rand(2.4, 3.6);

      const centerX = containerW / 2;
      const centerY = containerH / 2;
      const zoneAngle = Math.atan2(zone.cy - 50, zone.cx - 50);
      const angle = zoneAngle + rand(-0.22, 0.22);

      const isSpiralModeForSpawn = typeRef.current === 'spiral';
      const spawnRadius = isSpiralModeForSpawn
        ? 0
        : (blankAreaRef.current / 100) * Math.hypot(containerW / 2, containerH / 2);

      const spawnX = centerX + Math.cos(angle) * spawnRadius;
      const spawnY = centerY + Math.sin(angle) * spawnRadius;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      const el = document.createElement('div');
      el.setAttribute('data-cta-tile', '1');
      el.style.cssText = `
        position: absolute;
        width: ${tileW}px;
        height: ${tileH}px;
        left: ${spawnX}px;
        top: ${spawnY}px;
        transform-origin: center center;
        border-radius: 16px;
        padding: 4px;
        background: #181922;
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 22px 54px rgba(0, 0, 0, 0.72);
        overflow: hidden;
        z-index: ${zIndexRef.current++};
        pointer-events: none;
        will-change: transform, opacity;
        translate: -50% -50%;
        opacity: 0;
      `;

      const imgEl = document.createElement('img');
      imgEl.alt = '';
      imgEl.loading = 'eager';
      imgEl.decoding = 'async';
      imgEl.referrerPolicy = 'no-referrer';
      imgEl.style.cssText =
        'width:100%;height:100%;object-fit:cover;border-radius:12px;display:block;background:#14151B;';

      el.appendChild(imgEl);
      host.appendChild(el);

      function startAnimation() {
        if (pausedRef.current) {
          el.remove();
          return;
        }

        const appearDir = appearRef.current?.style ?? 'outToIn';
        const disappearDir = disappearRef.current?.style ?? 'outToIn';

        const entryDur = appearRef.current?.ease?.duration ?? 2;
        const holdDur = appearRef.current?.ease?.delay ?? 2;
        const zoopDur = disappearRef.current?.ease?.duration ?? 1;
        const entryEase = framerEaseToGsap(appearRef.current?.ease?.ease ?? 'easeInOut');
        const exitEase = framerEaseToGsap(disappearRef.current?.ease?.ease ?? 'easeInOut');

        const exitSign = disappearDir === 'inToOut' ? 1 : -1;
        const exitScale = disappearDir === 'inToOut' ? s3 : 0.08;
        const fadeOutPct = disappearRef.current?.fadeOut ?? 100;
        const fadeDur = zoopDur * (fadeOutPct / 100);

        const entryD = rand(70, 125);
        const exitD = rand(140, 230);

        let timelineRef: gsap.core.Timeline | null = null;
        const onDone = () => {
          if (timelineRef) activeTimelines.delete(timelineRef);
          gsap.set(el, { opacity: 0 });
          el.remove();
        };

        if (typeRef.current === 'spiral') {
          const path = SPIRAL_PATHS[Math.floor(Math.random() * SPIRAL_PATHS.length)];
          const R = Math.hypot(containerW / 2, containerH / 2) * 1.1;
          const startA = path.startAngle;
          const dirSetting = dirRef.current;
          const spinDir =
            dirSetting === 'clockwise'
              ? 1
              : dirSetting === 'anticlockwise'
              ? -1
              : path.spinDir;
          const turns = path.turns;

          const startR = appearDir === 'inToOut' ? 0 : R;
          const endR = disappearDir === 'inToOut' ? R : 0;
          const midR = R * (blankAreaRef.current / 100);
          const mid = pick([0.45, 0.5, 0.55]);

          const pathPos = (u: number): [number, number] => {
            const r =
              u <= mid
                ? startR + (midR - startR) * (u / mid)
                : midR + (endR - midR) * ((u - mid) / (1 - mid));
            const a = startA + spinDir * u * turns * Math.PI * 2;
            return [Math.cos(a) * r, Math.sin(a) * r];
          };

          const scaleAt = (u: number) => (appearDir === 'inToOut' ? s2 * u : s2 * (1 - u));
          const [sx, sy] = pathPos(0);

          const tl = gsap.timeline({ onComplete: onDone });
          timelineRef = tl;
          activeTimelines.add(tl);

          tl.set(el, {
            scale: scaleAt(0),
            opacity: 0,
            x: sx,
            y: sy,
            rotation: 0,
          });

          const totalDur = entryDur + holdDur + zoopDur;
          const appearEnd = entryDur;
          const driftEnd = entryDur + holdDur;
          const big = { t: 0 };

          tl.to(big, {
            t: 1,
            duration: totalDur,
            ease: 'none',
            onUpdate: () => {
              const t = big.t;
              const realT = t * totalDur;
              const u = Math.max(0, Math.min(1, t + Math.sin(t * Math.PI * 2) * 0.12));
              let op: number;
              if (realT < appearEnd) {
                op = entryDur > 0 ? realT / entryDur : 1;
              } else if (realT < driftEnd) {
                op = 1;
              } else {
                const since = realT - driftEnd;
                op = fadeDur > 0 ? Math.max(0, 1 - since / fadeDur) : 0;
              }
              const [x, y] = pathPos(u);
              gsap.set(el, { x, y, opacity: op, scale: scaleAt(u) });
            },
          });

          if (initialProgress > 0) tl.progress(initialProgress);
        } else if (appearDir === 'inToOut') {
          const x1 = cosA * entryD;
          const y1 = sinA * entryD;
          const x2 = x1 + exitSign * cosA * exitD;
          const y2 = y1 + exitSign * sinA * exitD;
          const driftF = 0.15;
          const xD = x1 + (x2 - x1) * driftF;
          const yD = y1 + (y2 - y1) * driftF;
          const scaleD = s2 + (exitScale - s2) * driftF;

          const tl = gsap
            .timeline({ onComplete: onDone })
            .set(el, { scale: s0, opacity: 1, x: 0, y: 0, rotation: 0 })
            .to(el, { scale: s2, x: x1, y: y1, duration: entryDur, ease: entryEase });
          timelineRef = tl;
          activeTimelines.add(tl);

          if (holdDur > 0) {
            tl.to(el, { scale: scaleD, x: xD, y: yD, duration: holdDur, ease: 'none' });
          }
          tl.to(el, { scale: exitScale, x: x2, y: y2, duration: zoopDur, ease: exitEase }).to(
            el,
            { opacity: 0, duration: fadeDur, ease: exitEase },
            '<'
          );

          if (initialProgress > 0) tl.progress(initialProgress);
        } else {
          // Default outToIn: swoops gently inward toward perimeter ring, drifts, fades out
          const startX = cosA * entryD * 2.1;
          const startY = sinA * entryD * 2.1;
          const exitX = exitSign * cosA * exitD;
          const exitY = exitSign * sinA * exitD;
          const driftF = 0.15;
          const xD = exitX * driftF;
          const yD = exitY * driftF;
          const scaleD = s2 + (exitScale - s2) * driftF;

          const tl = gsap
            .timeline({ onComplete: onDone })
            .set(el, {
              scale: Math.min(2.2, s3 * 0.72),
              opacity: 0,
              x: startX,
              y: startY,
              rotation: 0,
            })
            .to(el, { scale: s2, opacity: 1, x: 0, y: 0, duration: entryDur, ease: entryEase });
          timelineRef = tl;
          activeTimelines.add(tl);

          if (holdDur > 0) {
            tl.to(el, { scale: scaleD, x: xD, y: yD, duration: holdDur, ease: 'none' });
          }
          tl.to(el, { scale: exitScale, x: exitX, y: exitY, duration: zoopDur, ease: exitEase }).to(
            el,
            { opacity: 0, duration: fadeDur, ease: exitEase },
            '<'
          );

          if (initialProgress > 0) tl.progress(initialProgress);
        }
      }

      imgEl.onerror = () => {
        el.remove();
      };
      imgEl.src = imgSrc;

      if (typeof imgEl.decode === 'function') {
        imgEl
          .decode()
          .then(startAnimation)
          .catch(() => {
            el.remove();
          });
      } else if (imgEl.complete && imgEl.naturalWidth > 0) {
        startAnimation();
      } else {
        imgEl.onload = startAnimation;
      }
    }

    // Seed an initial set of tiles across timeline progress so the halo is populated immediately
    spawnTile(0.25);
    spawnTile(0.5);
    spawnTile(0.75);

    let lastSpawn = performance.now();
    let batchCount = 0;
    let nextBatchAt = 0;

    timerRef.current = setInterval(() => {
      if (pausedRef.current || !inViewportRef.current) return;
      const target = Math.max(1, Math.round(crowdDensityRef.current));
      const delaySec = Math.max(0, crowdDelayRef.current);
      const now = performance.now();

      if (delaySec === 0) {
        const entryDur = appearRef.current?.ease?.duration ?? 2;
        const holdDur = appearRef.current?.ease?.delay ?? 2;
        const zoopDur = disappearRef.current?.ease?.duration ?? 1;
        const lifetimeMs = (entryDur + holdDur + zoopDur) * 1000;
        const spawnInterval = Math.max(120, lifetimeMs / target);
        if (now - lastSpawn >= spawnInterval) {
          spawnTile(0);
          lastSpawn = now;
        }
        return;
      }

      if (now < nextBatchAt) return;
      if (batchCount < target && now - lastSpawn >= 80) {
        spawnTile(0);
        batchCount++;
        lastSpawn = now;
        if (batchCount >= target) {
          nextBatchAt = now + delaySec * 1000;
          batchCount = 0;
        }
      }
    }, 40);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      observer?.disconnect();
      clearAllTiles();
      zoneIdxRef.current = 0;
      zIndexRef.current = 1;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`relative w-full h-full overflow-hidden ${className}`}
      style={{ background }}
    >
      {showDotGrid && (
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.055]"
          style={{
            backgroundImage: 'radial-gradient(circle, rgba(164, 151, 255, 0.7) 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />
      )}
    </div>
  );
}

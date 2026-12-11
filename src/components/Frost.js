import React, { useEffect, useRef } from 'react';

// Each card's frost canvas is position: fixed and lines up with the ocean, so
// the compositor keeps it in place while scrolling and the card's clip-path
// just reveals the part behind it. It only repaints when the ink map changes.
// Its backing store is the one-pixel-per-cell ink map itself; the browser's
// bilinear upscale stands in for the old `backdrop-filter: blur(3px)`.
const entries = new Set();

export function updateFrost(map, cell, bg, version) {
  if (entries.size === 0 || !map) return;
  const w = map.width;
  const h = map.height;
  entries.forEach((e) => {
    if (!e.visible) return;
    const key = `${version}|${bg}|${cell}`;
    if (key === e.key) return;
    e.key = key;
    const { canvas, ctx } = e;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (e.cssW !== w * cell || e.cssH !== h * cell) {
      e.cssW = w * cell;
      e.cssH = h * cell;
      canvas.style.width = `${e.cssW}px`;
      canvas.style.height = `${e.cssH}px`;
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(map, 0, 0);
  });
}

export function FrostLayer({ tint }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas && canvas.getContext('2d');
    if (!wrap || !ctx) return undefined;
    const entry = { canvas, ctx, cssW: 0, cssH: 0, key: '', visible: false };

    let io = null;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(
        (list) => {
          entry.visible = list[list.length - 1].isIntersecting;
          if (!entry.visible) entry.key = '';
        },
        { rootMargin: '80px 0px' }
      );
      io.observe(wrap);
    } else {
      entry.visible = true;
    }
    entries.add(entry);
    return () => {
      entries.delete(entry);
      if (io) io.disconnect();
    };
  }, []);

  return (
    <span ref={wrapRef} aria-hidden="true" className="frost-layer">
      <canvas ref={canvasRef} />
      <span style={{ backgroundColor: tint }} />
    </span>
  );
}

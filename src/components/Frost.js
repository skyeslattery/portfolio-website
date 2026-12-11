import React, { useEffect, useRef } from 'react';

// CSS px per backing px. The browser's bilinear upscale of this low-res
// sample approximates the old `backdrop-filter: blur(3px)` at a tiny cost.
const FROST_SCALE = 5;

const entries = new Set();

export function updateFrost(map, cell, bg) {
  if (entries.size === 0 || !map) return;
  const mapW = map.width;
  const mapH = map.height;
  entries.forEach((e) => {
    if (!e.visible || e.bw === 0 || e.bh === 0) return;
    const r = e.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const ctx = e.ctx;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, e.bw, e.bh);

    const sx0 = r.left / cell;
    const sy0 = r.top / cell;
    const sw = r.width / cell;
    const sh = r.height / cell;
    const cx0 = Math.max(0, sx0);
    const cy0 = Math.max(0, sy0);
    const cx1 = Math.min(mapW, sx0 + sw);
    const cy1 = Math.min(mapH, sy0 + sh);
    if (cx1 <= cx0 || cy1 <= cy0) return;
    const kx = e.bw / sw;
    const ky = e.bh / sh;
    ctx.drawImage(map, cx0, cy0, cx1 - cx0, cy1 - cy0, (cx0 - sx0) * kx, (cy0 - sy0) * ky, (cx1 - cx0) * kx, (cy1 - cy0) * ky);
  });
}

export function FrostLayer({ tint }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas && canvas.getContext('2d');
    if (!ctx) return undefined;
    const entry = { canvas, ctx, bw: 0, bh: 0, visible: false };

    function size(w, h) {
      const bw = Math.max(1, Math.ceil(w / FROST_SCALE));
      const bh = Math.max(1, Math.ceil(h / FROST_SCALE));
      if (bw === entry.bw && bh === entry.bh) return;
      entry.bw = bw;
      entry.bh = bh;
      canvas.width = bw;
      canvas.height = bh;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }
    const rect = canvas.getBoundingClientRect();
    size(rect.width, rect.height);

    let ro = null;
    let io = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver((list) => {
        const box = list[0].contentRect;
        size(box.width, box.height);
      });
      ro.observe(canvas);
    }
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver(
        (list) => {
          entry.visible = list[list.length - 1].isIntersecting;
        },
        { rootMargin: '80px 0px' }
      );
      io.observe(canvas);
    } else {
      entry.visible = true;
    }
    entries.add(entry);
    return () => {
      entries.delete(entry);
      if (ro) ro.disconnect();
      if (io) io.disconnect();
    };
  }, []);

  return (
    <span aria-hidden="true" className="frost-layer">
      <canvas ref={canvasRef} />
      <span style={{ backgroundColor: tint }} />
    </span>
  );
}

import React, { useEffect, useRef } from 'react';

// Backing stores hold one pixel per ocean cell, matching the ink map they copy;
// the browser's bilinear upscale of that sample stands in for the old
// `backdrop-filter: blur(3px)`.
const entries = new Set();

export function updateFrost(map, cell, bg, version) {
  if (entries.size === 0 || !map) return;
  const mapW = map.width;
  const mapH = map.height;
  entries.forEach((e) => {
    if (!e.visible || e.cssW <= 0 || e.cssH <= 0) return;
    const bw = Math.ceil(e.cssW / cell) + 1;
    const bh = Math.ceil(e.cssH / cell) + 1;
    if (bw !== e.bw || bh !== e.bh) {
      e.bw = bw;
      e.bh = bh;
      e.canvas.width = bw;
      e.canvas.height = bh;
      e.ctx.imageSmoothingEnabled = true;
      e.key = '';
    }
    const r = e.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const key = `${version}|${bg}|${Math.round((r.left * 4) / cell)}|${Math.round((r.top * 4) / cell)}`;
    if (key === e.key) return;
    e.key = key;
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
    const entry = { canvas, ctx, bw: 0, bh: 0, cssW: 0, cssH: 0, key: '', visible: false };

    function size(w, h) {
      entry.cssW = w;
      entry.cssH = h;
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

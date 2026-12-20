// Drawing: scene -> <canvas>, plus PNG / SVG export.
//
// Shapes are drawn with roughjs for the hand-drawn look. Drawables are cached per
// element object; since elements are immutable, a changed element is a cache miss
// and an unchanged one is free.

import rough from "roughjs";
import {
  ACCENT,
  ELBOW_RADIUS,
  FONTS,
  GRID_SIZE,
  PAPER,
} from "./constants.js";
import { getImage, withImageSources } from "./images.js";
import {
  HANDLE_PAD,
  LINE_HEIGHT,
  diamondPoints,
  getArrowType,
  getBounds,
  getHandles,
  getSelectionBounds,
  isElbowArrow,
  isLinear,
  isSegmentHorizontal,
} from "./elements.js";

const generator = rough.generator();
const drawableCache = new WeakMap();
const roughCanvasCache = new WeakMap();

// ---------------------------------------------------------------- drawables

function roughOptions(el) {
  const opts = {
    seed: el.seed,
    roughness: el.roughness,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    bowing: 1,
  };
  if (el.strokeStyle === "dashed")
    opts.strokeLineDash = [el.strokeWidth * 4 + 4, el.strokeWidth * 3 + 4];
  if (el.strokeStyle === "dotted")
    opts.strokeLineDash = [0.1, el.strokeWidth * 2 + 4];
  if (el.backgroundColor !== "transparent") {
    opts.fill = el.backgroundColor;
    opts.fillStyle = el.fillStyle;
    opts.fillWeight = Math.max(1, el.strokeWidth / 2);
    opts.hachureGap = Math.max(6, el.strokeWidth * 4);
  }
  return opts;
}

export function arrowHeadSegments(el) {
  const pts = el.points;
  if (!pts || pts.length < 2) return [];
  const last = pts[pts.length - 1];
  const x2 = el.x + last[0];
  const y2 = el.y + last[1];
  // Walk backward to skip any zero-length / tiny trailing segment so the
  // arrowhead angle strictly follows the final visible segment.
  let prev = null;
  let length = 0;
  for (let i = pts.length - 2; i >= 0; i--) {
    const candidate = pts[i];
    const len = Math.hypot(last[0] - candidate[0], last[1] - candidate[1]);
    if (len >= 0.5) {
      prev = candidate;
      length = len;
      break;
    }
  }
  if (!prev) return [];
  const x1 = el.x + prev[0];
  const y1 = el.y + prev[1];
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = Math.min(Math.max(14, el.strokeWidth * 5), length * 0.6);
  const spread = (28 * Math.PI) / 180;
  return [angle + Math.PI - spread, angle + Math.PI + spread].map((a) => [
    [x2, y2],
    [x2 + Math.cos(a) * head, y2 + Math.sin(a) * head],
  ]);
}

// SVG path for an orthogonal elbow polyline with slight quadratic rounded bends.
// Each bend radius is clamped to half of the shorter adjacent segment.
export function elbowPath(points, radius = ELBOW_RADIUS) {
  const n = points.length;
  const f = (v) => Math.round(v * 100) / 100;
  if (n === 0) return "";
  if (n === 1) return `M${f(points[0][0])} ${f(points[0][1])}`;
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  if (n === 2 || radius <= 0) {
    for (let i = 1; i < n; i++) {
      d += ` L${f(points[i][0])} ${f(points[i][1])}`;
    }
    return d;
  }
  for (let i = 1; i < n - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    const l1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    const l2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    if (l1 < 1e-3 || l2 < 1e-3) {
      d += ` L${f(curr[0])} ${f(curr[1])}`;
      continue;
    }
    const u1 = [(prev[0] - curr[0]) / l1, (prev[1] - curr[1]) / l1];
    const u2 = [(next[0] - curr[0]) / l2, (next[1] - curr[1]) / l2];
    const cross = u1[0] * u2[1] - u1[1] * u2[0];
    if (Math.abs(cross) < 1e-3) {
      d += ` L${f(curr[0])} ${f(curr[1])}`;
      continue;
    }
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const sx = curr[0] + u1[0] * r;
    const sy = curr[1] + u1[1] * r;
    const ex = curr[0] + u2[0] * r;
    const ey = curr[1] + u2[1] * r;
    d += ` L${f(sx)} ${f(sy)} Q${f(curr[0])} ${f(curr[1])} ${f(ex)} ${f(ey)}`;
  }
  const last = points[n - 1];
  return `${d} L${f(last[0])} ${f(last[1])}`;
}

// SVG path for a rectangle with uniform rounded corners.
// The radius is clamped so it never exceeds half of the shorter side.
export function roundedRectPath(x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  return [
    `M${x + r} ${y}`,
    `L${x + w - r} ${y}`,
    `A${r} ${r} 0 0 1 ${x + w} ${y + r}`,
    `L${x + w} ${y + h - r}`,
    `A${r} ${r} 0 0 1 ${x + w - r} ${y + h}`,
    `L${x + r} ${y + h}`,
    `A${r} ${r} 0 0 1 ${x} ${y + h - r}`,
    `L${x} ${y + r}`,
    `A${r} ${r} 0 0 1 ${x + r} ${y}`,
    "Z",
  ].join(" ");
}

// SVG path for a polygon with rounded corners (used for diamonds).
// Each corner is replaced by a circular arc; the radius is limited so the arcs
// never overlap along an edge.
export function roundedPolygonPath(points, radius) {
  const n = points.length;
  const f = (v) => Math.round(v * 100) / 100;
  let d = "";
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const l1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]);
    const l2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    const v1 = [(prev[0] - curr[0]) / l1, (prev[1] - curr[1]) / l1];
    const v2 = [(next[0] - curr[0]) / l2, (next[1] - curr[1]) / l2];
    const dot = Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1]));
    const half = Math.tan(Math.acos(dot) / 2);
    const t = Math.min(radius / half, l1 / 2, l2 / 2);
    if (!(t > 0) || !Number.isFinite(t)) {
      d += `${i === 0 ? "M" : "L"}${f(curr[0])} ${f(curr[1])} `;
      continue;
    }
    const r = t * half;
    const sx = curr[0] + v1[0] * t;
    const sy = curr[1] + v1[1] * t;
    const ex = curr[0] + v2[0] * t;
    const ey = curr[1] + v2[1] * t;
    const cross = -(v1[0] * v2[1] - v1[1] * v2[0]);
    d += `${i === 0 ? "M" : "L"}${f(sx)} ${f(sy)} A${f(r)} ${f(r)} 0 0 ${cross > 0 ? 1 : 0} ${f(ex)} ${f(ey)} `;
  }
  return `${d}Z`;
}

// Returns rough drawables for roughjs-drawn types; empty for freedraw / text.
export function getDrawables(el) {
  const cached = drawableCache.get(el);
  if (cached) return cached;

  const opts = roughOptions(el);
  const b = getBounds(el);
  let drawables = [];
  switch (el.type) {
    case "rectangle":
      if (b.w >= 1 && b.h >= 1) {
        const radius = el.borderRadius ?? 0;
        drawables = [
          radius > 0
            ? generator.path(roundedRectPath(b.x, b.y, b.w, b.h, radius), opts)
            : generator.rectangle(b.x, b.y, b.w, b.h, opts),
        ];
      }
      break;
    case "diamond":
      if (b.w >= 1 && b.h >= 1) {
        const radius = el.borderRadius ?? 0;
        const pts = diamondPoints(b);
        drawables = [
          radius > 0
            ? generator.path(roundedPolygonPath(pts, radius), opts)
            : generator.polygon(pts, opts),
        ];
      }
      break;
    case "ellipse":
      if (b.w >= 1 && b.h >= 1)
        drawables = [
          generator.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, opts),
        ];
      break;
    case "line":
    case "arrow": {
      if (el.points.length >= 2) {
        const abs = el.points.map(([px, py]) => [el.x + px, el.y + py]);
        const lineOpts = { ...opts, fill: undefined };
        const arrowType = el.type === "arrow" ? getArrowType(el) : "sharp";
        drawables = [
          arrowType === "elbow"
            ? generator.path(elbowPath(abs, ELBOW_RADIUS), lineOpts)
            : arrowType === "curved" && abs.length >= 3
              ? generator.curve(abs, lineOpts)
              : generator.linearPath(abs, lineOpts),
        ];
        if (el.type === "arrow") {
          const headOpts = { ...lineOpts, strokeLineDash: undefined };
          for (const [[ax, ay], [bx, by]] of arrowHeadSegments(el)) {
            drawables.push(generator.line(ax, ay, bx, by, headOpts));
          }
        }
      }
      break;
    }
    default:
      break;
  }
  drawableCache.set(el, drawables);
  return drawables;
}

// SVG path string for a freehand stroke (smoothed through midpoints).
export function freedrawPath(el) {
  const p = el.points.map(([px, py]) => [el.x + px, el.y + py]);
  const f = (n) => Math.round(n * 100) / 100;
  if (p.length === 1)
    return `M${f(p[0][0])} ${f(p[0][1])} L${f(p[0][0])} ${f(p[0][1])}`;
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  if (p.length === 2) return `${d} L${f(p[1][0])} ${f(p[1][1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2;
    const my = (p[i][1] + p[i + 1][1]) / 2;
    d += ` Q${f(p[i][0])} ${f(p[i][1])} ${f(mx)} ${f(my)}`;
  }
  const last = p[p.length - 1];
  return `${d} L${f(last[0])} ${f(last[1])}`;
}

// ---------------------------------------------------------------- canvas drawing

function getRoughCanvas(canvas) {
  let rc = roughCanvasCache.get(canvas);
  if (!rc) {
    rc = rough.canvas(canvas);
    roughCanvasCache.set(canvas, rc);
  }
  return rc;
}

export function drawElement(ctx, rc, el, alphaScale = 1) {
  ctx.save();
  ctx.globalAlpha = (el.opacity / 100) * alphaScale;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (el.type === "image") {
    const img = getImage(el.fileId || el.src);
    if (img) ctx.drawImage(img, el.x, el.y, el.width, el.height);
  } else if (el.type === "text") {
    ctx.font = `${el.fontSize}px ${FONTS[el.fontFamily] ?? FONTS.hand}`;
    ctx.fillStyle = el.strokeColor;
    ctx.textBaseline = "top";
    el.text.split("\n").forEach((line, i) => {
      ctx.fillText(
        line,
        el.x,
        el.y + i * el.fontSize * LINE_HEIGHT + el.fontSize * 0.08,
      );
    });
  } else if (el.type === "freedraw") {
    ctx.strokeStyle = el.strokeColor;
    ctx.lineWidth = el.strokeWidth;
    if (el.strokeStyle === "dashed")
      ctx.setLineDash([el.strokeWidth * 4 + 4, el.strokeWidth * 3 + 4]);
    if (el.strokeStyle === "dotted")
      ctx.setLineDash([0.1, el.strokeWidth * 2 + 4]);
    ctx.stroke(new Path2D(freedrawPath(el)));
  } else {
    for (const drawable of getDrawables(el)) rc.draw(drawable);
  }
  ctx.restore();
}

function drawGrid(ctx, view, width, height) {
  const size = GRID_SIZE * view.zoom;
  if (size < 8) return;
  ctx.save();
  ctx.fillStyle = "#d9dde3";
  const startX = ((view.x % size) + size) % size;
  const startY = ((view.y % size) + size) % size;
  const r = Math.max(0.8, Math.min(1.4, view.zoom * 0.9));
  for (let x = startX; x < width; x += size) {
    for (let y = startY; y < height; y += size) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawSelection(ctx, elements, selectedIds, zoom) {
  const selected = elements.filter((el) => selectedIds.includes(el.id));
  if (!selected.length) return;
  const px = 1 / zoom;
  const pad = HANDLE_PAD * px;

  ctx.save();
  ctx.strokeStyle = ACCENT;
  ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 1.5 * px;

  // Per-element outline when several are selected.
  if (selected.length > 1) {
    ctx.setLineDash([4 * px, 3 * px]);
    ctx.globalAlpha = 0.6;
    for (const el of selected) {
      const b = getBounds(el);
      ctx.strokeRect(b.x - 2 * px, b.y - 2 * px, b.w + 4 * px, b.h + 4 * px);
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  const handle = (x, y) => {
    const s = 8 * px;
    ctx.beginPath();
    ctx.roundRect(x - s / 2, y - s / 2, s, s, 2 * px);
    ctx.fill();
    ctx.stroke();
  };

  if (selected.length === 1 && isLinear(selected[0])) {
    const el = selected[0];
    if (isElbowArrow(el) && el.points.length >= 2) {
      handle(el.x + el.points[0][0], el.y + el.points[0][1]);
      const last = el.points[el.points.length - 1];
      handle(el.x + last[0], el.y + last[1]);
      for (let i = 0; i < el.points.length - 1; i++) {
        const a = el.points[i];
        const b = el.points[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (el.points.length > 2 && len * zoom < 12) continue;
        const mx = el.x + (a[0] + b[0]) / 2;
        const my = el.y + (a[1] + b[1]) / 2;
        const horizontal = isSegmentHorizontal(a, b);
        const rw = (horizontal ? 10 : 5) * px;
        const rh = (horizontal ? 5 : 10) * px;
        ctx.beginPath();
        ctx.roundRect(mx - rw / 2, my - rh / 2, rw, rh, 2.5 * px);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      for (const [qx, qy] of el.points) handle(el.x + qx, el.y + qy);
      if (el.type === "arrow" && el.points.length >= 2) {
        for (let i = 0; i < el.points.length - 1; i++) {
          const mx = el.x + (el.points[i][0] + el.points[i + 1][0]) / 2;
          const my = el.y + (el.points[i][1] + el.points[i + 1][1]) / 2;
          ctx.beginPath();
          ctx.arc(mx, my, 3.5 * px, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
  } else {
    const b = getSelectionBounds(selected);
    ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
    for (const [hx, hy] of Object.values(getHandles(b, pad))) handle(hx, hy);
  }
  ctx.restore();
}

// opts: { elements, view, selectedIds, grid, editingId, marquee, erasingIds, width, height, dpr }
export function renderScene(canvas, opts) {
  const {
    elements,
    view,
    selectedIds,
    grid,
    editingId,
    marquee,
    erasingIds,
    width,
    height,
    dpr,
  } = opts;
  const ctx = canvas.getContext("2d");
  const rc = getRoughCanvas(canvas);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, width, height);
  if (grid) drawGrid(ctx, view, width, height);

  ctx.setTransform(
    dpr * view.zoom,
    0,
    0,
    dpr * view.zoom,
    dpr * view.x,
    dpr * view.y,
  );

  for (const el of elements) {
    if (el.id === editingId) continue;
    drawElement(ctx, rc, el, erasingIds?.has(el.id) ? 0.2 : 1);
  }

  drawSelection(ctx, elements, selectedIds, view.zoom);

  if (marquee) {
    ctx.save();
    ctx.fillStyle = `${ACCENT}1f`;
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1 / view.zoom;
    ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h);
    ctx.strokeRect(marquee.x, marquee.y, marquee.w, marquee.h);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- export

function exportBox(elements, padding) {
  const b = getSelectionBounds(elements);
  if (!b) return null;
  return {
    x: b.x - padding,
    y: b.y - padding,
    w: Math.max(1, b.w + padding * 2),
    h: Math.max(1, b.h + padding * 2),
  };
}

const defaultCreateCanvas = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

// Returns a canvas with the elements drawn tightly, or null if there is nothing to draw.
export function exportToCanvas(
  elements,
  { scale = 2, background = true, dark = false, padding = 28 } = {},
  createCanvas = defaultCreateCanvas,
) {
  const box = exportBox(elements, padding);
  if (!box) return null;
  const w = Math.ceil(box.w * scale);
  const h = Math.ceil(box.h * scale);

  const scene = createCanvas(w, h);
  const ctx = scene.getContext("2d");
  const rc = rough.canvas(scene);
  if (background) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale);
  for (const el of elements) drawElement(ctx, rc, el);

  if (!dark) return scene;

  // Dark export: same colour inversion the live canvas uses.
  const out = createCanvas(w, h);
  const octx = out.getContext("2d");
  octx.filter = "invert(93%) hue-rotate(180deg)";
  octx.drawImage(scene, 0, 0);
  octx.filter = "none";
  return out;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export async function exportToSvg(
  elements,
  { background = true, padding = 28 } = {},
  doc = document,
) {
  const box = exportBox(elements, padding);
  if (!box) return null;
  const sources = await withImageSources(elements);

  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", String(Math.ceil(box.w)));
  svg.setAttribute("height", String(Math.ceil(box.h)));
  svg.setAttribute("viewBox", `${box.x} ${box.y} ${box.w} ${box.h}`);

  if (background) {
    const rect = doc.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(box.x));
    rect.setAttribute("y", String(box.y));
    rect.setAttribute("width", String(box.w));
    rect.setAttribute("height", String(box.h));
    rect.setAttribute("fill", "#ffffff");
    svg.appendChild(rect);
  }

  const rs = rough.svg(svg);
  for (const el of sources) {
    const g = doc.createElementNS(SVG_NS, "g");
    g.setAttribute("opacity", String(el.opacity / 100));
    g.setAttribute("stroke-linecap", "round");
    g.setAttribute("stroke-linejoin", "round");

    if (el.type === "image") {
      const image = doc.createElementNS(SVG_NS, "image");
      image.setAttribute("x", String(el.x));
      image.setAttribute("y", String(el.y));
      image.setAttribute("width", String(el.width));
      image.setAttribute("height", String(el.height));
      image.setAttribute("preserveAspectRatio", "none");
      image.setAttribute("href", el.src);
      g.appendChild(image);
    } else if (el.type === "text") {
      el.text.split("\n").forEach((line, i) => {
        const t = doc.createElementNS(SVG_NS, "text");
        t.setAttribute("x", String(el.x));
        t.setAttribute(
          "y",
          String(el.y + i * el.fontSize * LINE_HEIGHT + el.fontSize * 0.08),
        );
        t.setAttribute("dominant-baseline", "hanging");
        t.setAttribute("font-size", String(el.fontSize));
        t.setAttribute("font-family", FONTS[el.fontFamily] ?? FONTS.hand);
        t.setAttribute("fill", el.strokeColor);
        t.setAttribute("xml:space", "preserve");
        t.textContent = line;
        g.appendChild(t);
      });
    } else if (el.type === "freedraw") {
      const path = doc.createElementNS(SVG_NS, "path");
      path.setAttribute("d", freedrawPath(el));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", el.strokeColor);
      path.setAttribute("stroke-width", String(el.strokeWidth));
      g.appendChild(path);
    } else {
      for (const drawable of getDrawables(el)) g.appendChild(rs.draw(drawable));
    }
    svg.appendChild(g);
  }
  return svg;
}

export function svgToString(svg) {
  return new XMLSerializer().serializeToString(svg);
}
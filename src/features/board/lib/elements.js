// Element model + pure helpers (bounds, hit testing, transforms).
//
// Elements are treated as immutable: every change produces a new object, which
// is what makes undo/redo a simple stack of arrays.
//
// Shape elements (rectangle, diamond, ellipse) use x, y, width, height. Width and
// height can be negative while dragging; getBounds() always normalises.
// Line, arrow and freedraw elements use an origin (x, y) plus `points` that are
// relative to that origin.

import { ELBOW_SNAP, ELBOW_STUB, FONTS } from "./constants.js";
import { fitImageSize } from "./images.js";
import { clamp, distToSegment, pointInPolygon } from "./geometry.js";

let counter = 0;
export const uid = () =>
  `${Math.random().toString(36).slice(2, 9)}${(counter++).toString(36)}`;
const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

export const isLinear = (el) => el.type === "line" || el.type === "arrow";
export const hasPoints = (el) => isLinear(el) || el.type === "freedraw";
export const isShape = (el) =>
  el.type === "rectangle" || el.type === "diamond" || el.type === "ellipse";
export const isFilled = (el) =>
  isShape(el) && el.backgroundColor !== "transparent";

// Backward-compatible arrow type resolution:
// legacy arrows without `arrowType` behave as "curved" when they have 3+ points, else "sharp".
export function getArrowType(el) {
  if (el?.type !== "arrow") return "sharp";
  if (
    el.arrowType === "sharp" ||
    el.arrowType === "curved" ||
    el.arrowType === "elbow"
  ) {
    return el.arrowType;
  }
  return el.points?.length >= 3 ? "curved" : "sharp";
}
export const isElbowArrow = (el) => getArrowType(el) === "elbow";

export function createElement(type, x, y, style) {
  const el = {
    id: uid(),
    type,
    x,
    y,
    width: 0,
    height: 0,
    seed: randomSeed(),
    strokeColor: style.strokeColor,
    backgroundColor: style.backgroundColor,
    fillStyle: style.fillStyle,
    strokeWidth: style.strokeWidth,
    strokeStyle: style.strokeStyle,
    roughness: style.roughness,
    opacity: style.opacity,
  };
  if (type === "rectangle" || type === "diamond") {
    el.borderRadius = 0;
  }
  if (type === "line" || type === "arrow" || type === "freedraw") {
    el.points = [[0, 0]];
    el.backgroundColor = "transparent";
  }
  if (type === "arrow") {
    el.arrowType = style.arrowType ?? "sharp";
  }
  if (type === "text") {
    el.text = "";
    el.fontSize = style.fontSize;
    el.fontFamily = style.fontFamily;
    el.backgroundColor = "transparent";
  }
  if (type === "image") {
    el.fileId = "";
    el.naturalWidth = 0;
    el.naturalHeight = 0;
    el.backgroundColor = "transparent";
  }
  return el;
}

export function createImageElement(image, x, y, style) {
  const size = fitImageSize(image.width, image.height);
  return {
    ...createElement("image", x, y, style),
    fileId: image.fileId,
    name: image.name,
    naturalWidth: image.width,
    naturalHeight: image.height,
    width: size.width,
    height: size.height,
  };
}

// ---------------------------------------------------------------- text

let measureCtx = null;
export function measureText(text, fontSize, fontFamily) {
  if (!measureCtx)
    measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx.font = `${fontSize}px ${FONTS[fontFamily] ?? FONTS.hand}`;
  const lines = text.split("\n");
  const width = Math.max(
    8,
    ...lines.map((line) => measureCtx.measureText(line).width),
  );
  return { width, height: lines.length * fontSize * LINE_HEIGHT };
}
export const LINE_HEIGHT = 1.25;

export function withMeasuredText(el, patch = {}) {
  const next = { ...el, ...patch };
  const { width, height } = measureText(
    next.text,
    next.fontSize,
    next.fontFamily,
  );
  return { ...next, width, height };
}

// ---------------------------------------------------------------- bounds

export function getBounds(el) {
  if (hasPoints(el)) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [px, py] of el.points) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return { x: el.x + minX, y: el.y + minY, w: maxX - minX, h: maxY - minY };
  }
  return {
    x: Math.min(el.x, el.x + el.width),
    y: Math.min(el.y, el.y + el.height),
    w: Math.abs(el.width),
    h: Math.abs(el.height),
  };
}

export function getSelectionBounds(elements) {
  if (!elements.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getBounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function diamondPoints(b) {
  return [
    [b.x + b.w / 2, b.y],
    [b.x + b.w, b.y + b.h / 2],
    [b.x + b.w / 2, b.y + b.h],
    [b.x, b.y + b.h / 2],
  ];
}

// ---------------------------------------------------------------- hit testing

export function hitTest(el, px, py, tolerance) {
  const t = tolerance + el.strokeWidth / 2;
  const b = getBounds(el);

  switch (el.type) {
    case "rectangle": {
      if (
        isFilled(el) &&
        px >= b.x - t &&
        px <= b.x + b.w + t &&
        py >= b.y - t &&
        py <= b.y + b.h + t
      ) {
        return true;
      }
      const { x, y, w, h } = b;
      return (
        distToSegment(px, py, x, y, x + w, y) <= t ||
        distToSegment(px, py, x + w, y, x + w, y + h) <= t ||
        distToSegment(px, py, x + w, y + h, x, y + h) <= t ||
        distToSegment(px, py, x, y + h, x, y) <= t
      );
    }
    case "diamond": {
      const poly = diamondPoints(b);
      if (isFilled(el) && pointInPolygon(px, py, poly)) return true;
      for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i];
        const [x2, y2] = poly[(i + 1) % poly.length];
        if (distToSegment(px, py, x1, y1, x2, y2) <= t) return true;
      }
      return false;
    }
    case "ellipse": {
      const rx = b.w / 2;
      const ry = b.h / 2;
      const cx = b.x + rx;
      const cy = b.y + ry;
      const r = Math.max(1, Math.min(rx, ry));
      const d = Math.hypot(
        (px - cx) / Math.max(rx, 0.5),
        (py - cy) / Math.max(ry, 0.5),
      );
      return isFilled(el) ? d <= 1 + t / r : Math.abs(d - 1) * r <= t;
    }
    case "line":
    case "arrow":
    case "freedraw": {
      const pts = el.points;
      if (pts.length === 1)
        return (
          Math.hypot(px - (el.x + pts[0][0]), py - (el.y + pts[0][1])) <= t + 2
        );
      for (let i = 0; i < pts.length - 1; i++) {
        if (
          distToSegment(
            px,
            py,
            el.x + pts[i][0],
            el.y + pts[i][1],
            el.x + pts[i + 1][0],
            el.y + pts[i + 1][1],
          ) <= t
        ) {
          return true;
        }
      }
      return false;
    }
    case "text":
    case "image":
      return (
        px >= b.x - t &&
        px <= b.x + b.w + t &&
        py >= b.y - t &&
        py <= b.y + b.h + t
      );
    default:
      return false;
  }
}

// Topmost element under the pointer (elements later in the array are drawn on top).
export function topElementAt(elements, px, py, tolerance) {
  for (let i = elements.length - 1; i >= 0; i--) {
    if (hitTest(elements[i], px, py, tolerance)) return elements[i];
  }
  return null;
}

// ---------------------------------------------------------------- orthogonal elbow routing

const SIDE_NORMALS = {
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

const isHorizontalSide = (side) => side === "left" || side === "right";

export function isSegmentHorizontal(a, b) {
  return Math.abs(a[1] - b[1]) <= Math.abs(a[0] - b[0]);
}

// Remove consecutive duplicate points and merge redundant collinear points
// while keeping the start and end coordinates exact.
export function normalizeOrthogonalPoints(points, eps = 0.5) {
  if (!Array.isArray(points) || points.length <= 1) {
    return points ? points.map(([x, y]) => [x, y]) : [];
  }
  const start = [points[0][0], points[0][1]];
  const end = [points[points.length - 1][0], points[points.length - 1][1]];

  const dedup = [start];
  for (let i = 1; i < points.length; i++) {
    const prev = dedup[dedup.length - 1];
    const [x, y] = points[i];
    if (Math.hypot(x - prev[0], y - prev[1]) > eps) {
      dedup.push([x, y]);
    }
  }
  if (dedup.length === 1) {
    if (Math.hypot(end[0] - start[0], end[1] - start[1]) > eps) {
      dedup.push(end);
    }
    return dedup;
  }
  dedup[dedup.length - 1] = end;

  const out = [];
  for (const pt of dedup) {
    out.push([pt[0], pt[1]]);
    while (out.length >= 3) {
      const a = out[out.length - 3];
      const b = out[out.length - 2];
      const c = out[out.length - 1];
      const sameX =
        Math.abs(a[0] - b[0]) <= eps && Math.abs(b[0] - c[0]) <= eps;
      const sameY =
        Math.abs(a[1] - b[1]) <= eps && Math.abs(b[1] - c[1]) <= eps;
      if (sameX || sameY) {
        out.splice(out.length - 2, 1);
      } else {
        break;
      }
    }
  }
  // Ensure consecutive points stay strictly aligned on their shared axis.
  for (let i = 1; i < out.length - 1; i++) {
    const prev = out[i - 1];
    if (isSegmentHorizontal(prev, out[i])) out[i][1] = prev[1];
    else out[i][0] = prev[0];
  }
  return out;
}

// Nearest side ("top" | "bottom" | "left" | "right") of a shape to world point (wx, wy).
export function getShapeAnchorSide(shape, wx, wy) {
  const b = getBounds(shape);
  const dLeft = Math.abs(wx - b.x);
  const dRight = Math.abs(b.x + b.w - wx);
  const dTop = Math.abs(wy - b.y);
  const dBottom = Math.abs(b.y + b.h - wy);
  const min = Math.min(dLeft, dRight, dTop, dBottom);
  if (min === dTop) return "top";
  if (min === dBottom) return "bottom";
  if (min === dLeft) return "left";
  return "right";
}

// Find the topmost shape whose bounds are within `tolerance` of (wx, wy) and return its anchor side.
export function findShapeAnchorSide(
  elements,
  wx,
  wy,
  tolerance = 16,
  excludeId = null,
) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.id === excludeId || !isShape(el)) continue;
    const b = getBounds(el);
    if (
      wx >= b.x - tolerance &&
      wx <= b.x + b.w + tolerance &&
      wy >= b.y - tolerance &&
      wy <= b.y + b.h + tolerance
    ) {
      return getShapeAnchorSide(el, wx, wy);
    }
  }
  return null;
}

function routeOneSided(start, end, startSide, stub) {
  const [sx, sy] = start;
  const [ex, ey] = end;
  const [nx, ny] = SIDE_NORMALS[startSide];
  const ps = [sx + nx * stub, sy + ny * stub];
  if (isHorizontalSide(startSide)) {
    const forward = (ex - sx) * nx >= stub;
    if (forward) return [start, [ex, sy], end];
    return [start, ps, [ps[0], ey], end];
  }
  const forward = (ey - sy) * ny >= stub;
  if (forward) return [start, [sx, ey], end];
  return [start, ps, [ex, ps[1]], end];
}

// Compute orthogonal 90-degree waypoints between relative `start` and `end`.
export function routeElbowPoints(
  start,
  end,
  { startSide = null, endSide = null, stub = ELBOW_STUB } = {},
) {
  const [sx, sy] = start;
  const [ex, ey] = end;
  const dx = ex - sx;
  const dy = ey - sy;
  if (Math.hypot(dx, dy) < 1) {
    return [
      [sx, sy],
      [ex, ey],
    ];
  }

  let raw;
  if (startSide && endSide) {
    const [nsx, nsy] = SIDE_NORMALS[startSide];
    const [nex, ney] = SIDE_NORMALS[endSide];
    const ps = [sx + nsx * stub, sy + nsy * stub];
    const pe = [ex + nex * stub, ey + ney * stub];
    const sH = isHorizontalSide(startSide);
    const eH = isHorizontalSide(endSide);

    if (sH && eH) {
      if (startSide === endSide) {
        const outX =
          startSide === "right"
            ? Math.max(ps[0], pe[0])
            : Math.min(ps[0], pe[0]);
        raw = [start, [outX, sy], [outX, ey], end];
      } else {
        const separated = (ex - sx) * nsx >= 0;
        if (separated) {
          const midX = (sx + ex) / 2;
          raw = [start, [midX, sy], [midX, ey], end];
        } else {
          const midY = (ps[1] + pe[1]) / 2;
          raw = [start, ps, [ps[0], midY], [pe[0], midY], pe, end];
        }
      }
    } else if (!sH && !eH) {
      if (startSide === endSide) {
        const outY =
          startSide === "bottom"
            ? Math.max(ps[1], pe[1])
            : Math.min(ps[1], pe[1]);
        raw = [start, [sx, outY], [ex, outY], end];
      } else {
        const separated = (ey - sy) * nsy >= 0;
        if (separated) {
          const midY = (sy + ey) / 2;
          raw = [start, [sx, midY], [ex, midY], end];
        } else {
          const midX = (ps[0] + pe[0]) / 2;
          raw = [start, ps, [midX, ps[1]], [midX, pe[1]], pe, end];
        }
      }
    } else if (sH) {
      const sOk = (ex - sx) * nsx >= stub;
      const eOk = (sy - ey) * ney >= stub;
      if (sOk && eOk) {
        raw = [start, [ex, sy], end];
      } else if (!sOk && eOk) {
        raw = [start, ps, [ps[0], ey], end];
      } else if (sOk && !eOk) {
        raw = [start, [ps[0], sy], [ps[0], pe[1]], pe, end];
      } else {
        raw = [start, ps, [ps[0], pe[1]], pe, end];
      }
    } else {
      const sOk = (ey - sy) * nsy >= stub;
      const eOk = (sx - ex) * nex >= stub;
      if (sOk && eOk) {
        raw = [start, [sx, ey], end];
      } else if (!sOk && eOk) {
        raw = [start, ps, [ex, ps[1]], end];
      } else if (sOk && !eOk) {
        raw = [start, [sx, ps[1]], [pe[0], ps[1]], pe, end];
      } else {
        raw = [start, ps, [pe[0], ps[1]], pe, end];
      }
    }
  } else if (startSide) {
    raw = routeOneSided(start, end, startSide, stub);
  } else if (endSide) {
    raw = routeOneSided(end, start, endSide, stub).reverse();
  } else {
    if (Math.abs(dx) <= 0.5 || Math.abs(dy) <= 0.5) {
      raw = [start, end];
    } else if (Math.abs(dx) >= Math.abs(dy)) {
      const midX = (sx + ex) / 2;
      raw = [start, [midX, sy], [midX, ey], end];
    } else {
      const midY = (sy + ey) / 2;
      raw = [start, [sx, midY], [ex, midY], end];
    }
  }
  return normalizeOrthogonalPoints(raw);
}

// Slide a horizontal elbow segment along Y or a vertical segment along X.
// Returns { points, segIndex } without collapsing the active segment mid-drag,
// while snapping to neighboring segment axes within `snapTol`.
// Call normalizeOrthogonalPoints(points) on pointer up.
export function moveElbowSegment(
  points,
  segIndex,
  targetX,
  targetY,
  snapTol = ELBOW_SNAP,
) {
  let pts = points.map(([x, y]) => [x, y]);
  let idx = segIndex;
  if (pts.length < 2 || idx < 0 || idx >= pts.length - 1) {
    return { points: pts, segIndex: idx };
  }

  const horizontal = isSegmentHorizontal(pts[idx], pts[idx + 1]);

  if (pts.length === 2) {
    // 2-point axis-aligned elbow arrow: expand into a 4-point bracket/U-shape.
    const [sx, sy] = pts[0];
    const [ex, ey] = pts[1];
    if (horizontal) {
      const y = Math.abs(targetY - sy) <= snapTol ? sy : targetY;
      return {
        points: [
          [sx, sy],
          [sx, y],
          [ex, y],
          [ex, ey],
        ],
        segIndex: 1,
      };
    }
    const x = Math.abs(targetX - sx) <= snapTol ? sx : targetX;
    return {
      points: [
        [sx, sy],
        [x, sy],
        [x, ey],
        [ex, ey],
      ],
      segIndex: 1,
    };
  }

  // Pin fixed endpoints when dragging the first or last segment by inserting a stub vertex.
  if (idx === 0) {
    pts.unshift([pts[0][0], pts[0][1]]);
    idx = 1;
  } else if (idx === pts.length - 2) {
    const last = pts[pts.length - 1];
    pts.push([last[0], last[1]]);
  }

  if (horizontal) {
    let y = targetY;
    if (idx - 2 >= 0 && Math.abs(y - pts[idx - 2][1]) <= snapTol) {
      y = pts[idx - 2][1];
    } else if (
      idx + 2 < pts.length &&
      Math.abs(y - pts[idx + 2][1]) <= snapTol
    ) {
      y = pts[idx + 2][1];
    }
    pts[idx][1] = y;
    pts[idx + 1][1] = y;
  } else {
    let x = targetX;
    if (idx - 2 >= 0 && Math.abs(x - pts[idx - 2][0]) <= snapTol) {
      x = pts[idx - 2][0];
    } else if (
      idx + 2 < pts.length &&
      Math.abs(x - pts[idx + 2][0]) <= snapTol
    ) {
      x = pts[idx + 2][0];
    }
    pts[idx][0] = x;
    pts[idx + 1][0] = x;
  }

  return { points: pts, segIndex: idx };
}

// ---------------------------------------------------------------- handles

export const HANDLE_NAMES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

// Handles sit on the selection bounds expanded by `pad` (world units).
export function getHandles(b, pad) {
  const x0 = b.x - pad;
  const y0 = b.y - pad;
  const x1 = b.x + b.w + pad;
  const y1 = b.y + b.h + pad;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return {
    nw: [x0, y0],
    n: [mx, y0],
    ne: [x1, y0],
    e: [x1, my],
    se: [x1, y1],
    s: [mx, y1],
    sw: [x0, y1],
    w: [x0, my],
  };
}

export const HANDLE_PAD = 6; // screen px
export const HANDLE_HIT = 9; // screen px radius

export function hitHandle(b, px, py, zoom) {
  const handles = getHandles(b, HANDLE_PAD / zoom);
  const r = HANDLE_HIT / zoom;
  for (const name of HANDLE_NAMES) {
    const [hx, hy] = handles[name];
    if (Math.abs(px - hx) <= r && Math.abs(py - hy) <= r) return name;
  }
  return null;
}

// Index of the point handle under the pointer for a selected line/arrow, or -1.
// For elbow arrows, only start and end points are draggable vertex handles.
export function hitPoint(el, px, py, zoom) {
  const r = HANDLE_HIT / zoom;
  const elbow = isElbowArrow(el);
  const indices =
    elbow && el.points.length >= 2
      ? [0, el.points.length - 1]
      : el.points.map((_, i) => i);
  for (const i of indices) {
    if (
      Math.hypot(
        px - (el.x + el.points[i][0]),
        py - (el.y + el.points[i][1]),
      ) <= r
    )
      return i;
  }
  return -1;
}

// Segment index of the virtual midpoint handle under the pointer for a selected arrow, or -1.
export function hitMidpoint(el, px, py, zoom) {
  if (el.type !== "arrow" || el.points.length < 2) return -1;
  const r = HANDLE_HIT / zoom;
  const elbow = isElbowArrow(el);
  for (let i = 0; i < el.points.length - 1; i++) {
    const a = el.points[i];
    const b = el.points[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (elbow && el.points.length > 2 && len * zoom < 12) continue;
    const mx = el.x + (a[0] + b[0]) / 2;
    const my = el.y + (a[1] + b[1]) / 2;
    if (Math.hypot(px - mx, py - my) <= r) return i;
  }
  return -1;
}

// Project point (px, py) onto segment (x1, y1)-(x2, y2).
export function projectOntoSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (!lenSq) return [x1, y1];
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return [x1 + t * dx, y1 + t * dy];
}

// ---------------------------------------------------------------- transforms

// Scale an element about the anchor (ax, ay) by (sx, sy). Negative factors flip.
export function scaleElement(orig, ax, ay, sx, sy) {
  if (orig.type === "text") {
    const b = getBounds(orig);
    const ts = Math.abs(sy === 1 && sx !== 1 ? sx : sy);
    const fontSize = clamp(Math.round(orig.fontSize * ts), 8, 400);
    const minX = sx >= 0 ? ax + (b.x - ax) * sx : ax + (b.x + b.w - ax) * sx;
    const minY = sy >= 0 ? ay + (b.y - ay) * sy : ay + (b.y + b.h - ay) * sy;
    return withMeasuredText(orig, { x: minX, y: minY, fontSize });
  }
  const next = {
    ...orig,
    x: ax + (orig.x - ax) * sx,
    y: ay + (orig.y - ay) * sy,
  };
  if (orig.points) {
    next.points = orig.points.map(([px, py]) => [px * sx, py * sy]);
  } else {
    next.width = orig.width * sx;
    next.height = orig.height * sy;
  }
  return next;
}

// Make width/height positive so stored shapes are tidy once a drag finishes.
export function normalizeElement(el) {
  if (hasPoints(el) || el.type === "text") return el;
  let { x, y, width, height } = el;
  if (width < 0) {
    x += width;
    width = -width;
  }
  if (height < 0) {
    y += height;
    height = -height;
  }
  return { ...el, x, y, width, height };
}

// True when a just-drawn element is too small to be intentional (a stray click).
export function isDegenerate(el) {
  if (el.type === "freedraw" || el.type === "text" || el.type === "image")
    return false;
  if (isLinear(el)) {
    const [p0, p1] = [el.points[0], el.points[el.points.length - 1]];
    return Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 3;
  }
  return Math.abs(el.width) < 3 && Math.abs(el.height) < 3;
}

// ---------------------------------------------------------------- ordering / cloning

export function reorder(elements, ids, direction) {
  const sel = new Set(ids);
  const arr = [...elements];
  if (direction === "front")
    return [
      ...arr.filter((e) => !sel.has(e.id)),
      ...arr.filter((e) => sel.has(e.id)),
    ];
  if (direction === "back")
    return [
      ...arr.filter((e) => sel.has(e.id)),
      ...arr.filter((e) => !sel.has(e.id)),
    ];
  if (direction === "forward") {
    for (let i = arr.length - 2; i >= 0; i--) {
      if (sel.has(arr[i].id) && !sel.has(arr[i + 1].id))
        [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
    }
  } else if (direction === "backward") {
    for (let i = 1; i < arr.length; i++) {
      if (sel.has(arr[i].id) && !sel.has(arr[i - 1].id))
        [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
    }
  }
  return arr;
}

export function cloneElements(elements, dx = 0, dy = 0) {
  const groupRemap = new Map();
  return elements.map((el) => {
    let groupId = el.groupId ?? null;
    if (groupId) {
      if (!groupRemap.has(groupId)) groupRemap.set(groupId, uid());
      groupId = groupRemap.get(groupId);
    }
    return {
      ...el,
      id: uid(),
      x: el.x + dx,
      y: el.y + dy,
      points: el.points ? el.points.map((p) => [...p]) : undefined,
      groupId: groupId ?? undefined,
    };
  });
}

export function expandIdsToGroups(elements, ids) {
  const wanted = new Set(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const el of elements) {
      if (!el.groupId) continue;
      const inGroup = wanted.has(el.id);
      const groupSelected = elements.some((e) => e.groupId === el.groupId && wanted.has(e.id));
      if (inGroup || groupSelected) {
        for (const member of elements) {
          if (member.groupId === el.groupId && !wanted.has(member.id)) {
            wanted.add(member.id);
            changed = true;
          }
        }
      }
    }
  }
  return elements.filter((el) => wanted.has(el.id)).map((el) => el.id);
}

export function groupElements(elements, ids) {
  if (ids.length < 2) return elements;
  const sel = new Set(ids);
  const groupId = uid();
  return elements.map((el) => (sel.has(el.id) ? { ...el, groupId } : el));
}

export function ungroupElements(elements, ids) {
  const sel = new Set(ids);
  return elements.map((el) => (sel.has(el.id) && el.groupId ? { ...el, groupId: undefined } : el));
}

export function selectedGroupId(elements, ids) {
  if (ids.length < 2) return null;
  const sel = elements.filter((el) => ids.includes(el.id));
  const gid = sel[0]?.groupId;
  if (!gid) return null;
  return sel.every((el) => el.groupId === gid) ? gid : null;
}
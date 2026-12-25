import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_STYLE } from "../src/features/board/lib/constants.js";
import {
  cloneElements,
  createElement,
  createImageElement,
  expandIdsToGroups,
  findShapeAnchorSide,
  getArrowType,
  getBounds,
  getSelectionBounds,
  getShapeAnchorSide,
  groupElements,
  hitHandle,
  hitMidpoint,
  hitPoint,
  hitTest,
  isDegenerate,
  moveElbowSegment,
  normalizeElement,
  normalizeOrthogonalPoints,
  reorder,
  routeElbowPoints,
  scaleElement,
  selectedGroupId,
  topElementAt,
  ungroupElements,
} from "../src/features/board/lib/elements.js";
import {
  distToSegment,
  pointInPolygon,
  snapAngle,
} from "../src/features/board/lib/geometry.js";

const make = (type, x, y, w, h, extra = {}) => ({
  ...createElement(type, x, y, DEFAULT_STYLE),
  width: w,
  height: h,
  ...extra,
});
const line = (x, y, dx, dy) => ({
  ...createElement("line", x, y, DEFAULT_STYLE),
  points: [
    [0, 0],
    [dx, dy],
  ],
});

test("geometry helpers", () => {
  assert.equal(distToSegment(5, 5, 0, 0, 10, 0), 5);
  assert.equal(distToSegment(-3, 0, 0, 0, 10, 0), 3);
  assert.ok(
    pointInPolygon(5, 5, [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]),
  );
  assert.ok(
    !pointInPolygon(15, 5, [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]),
  );
  const [sx, sy] = snapAngle(10, 1);
  assert.ok(Math.abs(sy) < 1e-9 && Math.abs(sx - Math.hypot(10, 1)) < 1e-9);
});

test("rectangle hit testing: hollow vs filled", () => {
  const hollow = make("rectangle", 0, 0, 100, 60);
  assert.ok(hitTest(hollow, 50, 0, 4), "on the top edge");
  assert.ok(
    !hitTest(hollow, 50, 30, 4),
    "inside a hollow rectangle is not a hit",
  );
  const filled = make("rectangle", 0, 0, 100, 60, {
    backgroundColor: "#ffc9c9",
  });
  assert.ok(hitTest(filled, 50, 30, 4), "inside a filled rectangle is a hit");
  assert.ok(!hitTest(filled, 130, 30, 4), "outside");
});

test("negative width/height (dragging up-left) still hits and bounds correctly", () => {
  const r = make("rectangle", 100, 100, -50, -40);
  assert.deepEqual(getBounds(r), { x: 50, y: 60, w: 50, h: 40 });
  assert.ok(hitTest(r, 75, 60, 4));
});

test("ellipse and diamond hit testing", () => {
  const e = make("ellipse", 0, 0, 100, 60);
  assert.ok(hitTest(e, 50, 0, 4), "top of ellipse");
  assert.ok(hitTest(e, 100, 30, 4), "right of ellipse");
  assert.ok(!hitTest(e, 5, 5, 2), "bounding-box corner is outside the ellipse");
  const d = make("diamond", 0, 0, 100, 100, { backgroundColor: "#a5d8ff" });
  assert.ok(hitTest(d, 50, 50, 4), "centre of filled diamond");
  assert.ok(!hitTest(d, 5, 5, 2), "corner of bbox is outside the diamond");
});

test("line hit testing and topmost selection", () => {
  const l = line(0, 0, 100, 100);
  assert.ok(hitTest(l, 50, 52, 4));
  assert.ok(!hitTest(l, 50, 80, 4));
  const bottom = make("rectangle", 0, 0, 100, 100, {
    backgroundColor: "#b2f2bb",
  });
  const top = make("rectangle", 20, 20, 100, 100, {
    backgroundColor: "#ffec99",
  });
  assert.equal(topElementAt([bottom, top], 50, 50, 4).id, top.id);
  assert.equal(topElementAt([bottom, top], 5, 5, 4).id, bottom.id);
  assert.equal(topElementAt([bottom, top], 500, 500, 4), null);
});

test("scaleElement scales shapes and points about an anchor", () => {
  const r = make("rectangle", 10, 10, 100, 50);
  const s = scaleElement(r, 10, 10, 2, 3);
  assert.deepEqual([s.x, s.y, s.width, s.height], [10, 10, 200, 150]);

  const l = line(10, 10, 40, 20);
  const sl = scaleElement(l, 10, 10, 0.5, 2);
  assert.deepEqual(sl.points, [
    [0, 0],
    [20, 40],
  ]);

  // Flip across the right edge: the shape lands on the other side of the anchor.
  const flipped = normalizeElement(scaleElement(r, 110, 10, -1, 1));
  assert.deepEqual(getBounds(flipped), { x: 110, y: 10, w: 100, h: 50 });
  assert.ok(Object.is(r.width, 100), "original is not mutated");
});

test("selection bounds and handle hit", () => {
  const a = make("rectangle", 0, 0, 10, 10);
  const b = make("ellipse", 40, 30, 20, 20);
  const box = getSelectionBounds([a, b]);
  assert.deepEqual(box, { x: 0, y: 0, w: 60, h: 50 });
  // Handles sit 6px outside the box at zoom 1.
  assert.equal(hitHandle(box, -6, -6, 1), "nw");
  assert.equal(hitHandle(box, 66, 56, 1), "se");
  assert.equal(hitHandle(box, 30, 25, 1), null);
});

test("reorder", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ({ id }));
  const ids = (arr) => arr.map((e) => e.id).join("");
  assert.equal(ids(reorder([a, b, c, d], ["b"], "front")), "acdb");
  assert.equal(ids(reorder([a, b, c, d], ["c"], "back")), "cabd");
  assert.equal(ids(reorder([a, b, c, d], ["b"], "forward")), "acbd");
  assert.equal(
    ids(reorder([a, b, c, d], ["c"], "backward")),
    "acbd".replace("acbd", "acbd") && "abcd".replace("bc", "cb"),
  );
  assert.equal(ids(reorder([a, b, c, d], ["b", "c"], "forward")), "adbc");
  assert.equal(ids(reorder([a, b, c, d], ["d"], "forward")), "abcd");
});

test("degenerate drags are discarded, real ones kept", () => {
  assert.ok(isDegenerate(make("rectangle", 0, 0, 1, 1)));
  assert.ok(!isDegenerate(make("rectangle", 0, 0, 20, 1)));
  assert.ok(isDegenerate(line(0, 0, 1, 1)));
  assert.ok(!isDegenerate(line(0, 0, 30, 0)));
});

test("images keep their source, fit the board and behave like bounds-based elements", () => {
  const img = createImageElement(
    { fileId: "file-1", name: "wide.png", width: 1200, height: 600 },
    0,
    0,
    DEFAULT_STYLE,
  );
  assert.equal(img.fileId, "file-1");
  assert.ok(!("src" in img));
  assert.deepEqual([img.width, img.height], [360, 180]);
  assert.ok(hitTest(img, 10, 10, 4));
  assert.ok(!hitTest(img, 400, 10, 4));
  assert.ok(!isDegenerate(img));
  const scaled = normalizeElement(scaleElement(img, 0, 0, 2, 0.5));
  assert.deepEqual(getBounds(scaled), { x: 0, y: 0, w: 720, h: 90 });
});

test("cloneElements gives new ids and deep-copies points", () => {
  const l = line(5, 5, 10, 10);
  const [c] = cloneElements([l], 16, 16);
  assert.notEqual(c.id, l.id);
  assert.equal(c.x, 21);
  c.points[1][0] = 999;
  assert.equal(l.points[1][0], 10);
});

test("grouping expands selection and clones with a fresh group id", () => {
  const a = { ...make("rectangle", 0, 0, 10, 10), id: "a" };
  const b = { ...make("rectangle", 20, 0, 10, 10), id: "b", groupId: "g1" };
  const c = { ...make("rectangle", 40, 0, 10, 10), id: "c", groupId: "g1" };
  const grouped = groupElements([a, b, c], ["a", "b"]);
  assert.ok(grouped.find((e) => e.id === "a").groupId);
  assert.equal(grouped.find((e) => e.id === "b").groupId, grouped.find((e) => e.id === "a").groupId);

  const expanded = expandIdsToGroups([a, b, c], ["b"]);
  assert.deepEqual(expanded.sort(), ["b", "c"]);
  assert.equal(selectedGroupId([a, b, c], ["b", "c"]), "g1");

  const ungrouped = ungroupElements([a, b, c], ["b", "c"]);
  assert.equal(ungrouped.find((e) => e.id === "b").groupId, undefined);
  assert.equal(ungrouped.find((e) => e.id === "c").groupId, undefined);

  const [cb, cc] = cloneElements([b, c], 5, 5);
  assert.ok(cb.groupId && cc.groupId);
  assert.equal(cb.groupId, cc.groupId);
  assert.notEqual(cb.groupId, "g1");
});

const isOrthogonal = (pts) => {
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = Math.abs(pts[i + 1][0] - pts[i][0]);
    const dy = Math.abs(pts[i + 1][1] - pts[i][1]);
    if (dx > 1e-6 && dy > 1e-6) return false;
  }
  return true;
};

test("getArrowType keeps legacy arrow compatibility", () => {
  const legacyStraight = {
    ...createElement("arrow", 0, 0, DEFAULT_STYLE),
    points: [
      [0, 0],
      [80, 20],
    ],
  };
  delete legacyStraight.arrowType;
  assert.equal(getArrowType(legacyStraight), "sharp");

  const legacyCurved = {
    ...legacyStraight,
    points: [
      [0, 0],
      [40, -30],
      [80, 20],
    ],
  };
  assert.equal(getArrowType(legacyCurved), "curved");

  const explicitElbow = { ...legacyCurved, arrowType: "elbow" };
  assert.equal(getArrowType(explicitElbow), "elbow");
  assert.equal(getArrowType({ ...legacyCurved, arrowType: "sharp" }), "sharp");
});

test("normalizeOrthogonalPoints removes duplicates and collinear waypoints", () => {
  const cleaned = normalizeOrthogonalPoints([
    [0, 0],
    [0, 0.1],
    [40, 0],
    [100, 0],
    [100, 50],
    [100, 50],
    [100, 120],
  ]);
  assert.deepEqual(cleaned, [
    [0, 0],
    [100, 0],
    [100, 120],
  ]);
  assert.ok(isOrthogonal(cleaned));
});

test("routeElbowPoints produces orthogonal Z-shape, L-shape and shape stubs", () => {
  // Horizontal-dominant free routing -> Z-shape via mid X
  const zH = routeElbowPoints([0, 0], [100, 60]);
  assert.deepEqual(zH, [
    [0, 0],
    [50, 0],
    [50, 60],
    [100, 60],
  ]);
  assert.ok(isOrthogonal(zH));

  // Vertical-dominant free routing -> Z-shape via mid Y
  const zV = routeElbowPoints([0, 0], [40, 100]);
  assert.deepEqual(zV, [
    [0, 0],
    [0, 50],
    [40, 50],
    [40, 100],
  ]);
  assert.ok(isOrthogonal(zV));

  // Same-side bound shapes exit and enter with perpendicular stub padding
  const stubbed = routeElbowPoints([0, 0], [0, 100], {
    startSide: "right",
    endSide: "right",
    stub: 20,
  });
  assert.deepEqual(stubbed, [
    [0, 0],
    [20, 0],
    [20, 100],
    [0, 100],
  ]);
  assert.ok(isOrthogonal(stubbed));

  // Backward facing bound shape exits with stub before turning
  const backward = routeElbowPoints([0, 0], [-80, 60], {
    startSide: "right",
    stub: 20,
  });
  assert.equal(backward[1][0], 20);
  assert.equal(backward[1][1], 0);
  assert.ok(isOrthogonal(backward));

  // Shape anchor side detection
  const rect = make("rectangle", 100, 100, 100, 60);
  assert.equal(getShapeAnchorSide(rect, 200, 130), "right");
  assert.equal(getShapeAnchorSide(rect, 150, 100), "top");
  assert.equal(findShapeAnchorSide([rect], 95, 130, 16), "left");
  assert.equal(findShapeAnchorSide([rect], 0, 0, 16), null);
});

test("moveElbowSegment locks axis, snaps neighbors, and keeps handles scoped", () => {
  const start = [
    [0, 0],
    [50, 0],
    [50, 100],
    [100, 100],
  ];
  // Middle segment (index 1) is vertical: only X changes
  const moved = moveElbowSegment(start, 1, 72, 999, 9);
  assert.deepEqual(moved.points, [
    [0, 0],
    [72, 0],
    [72, 100],
    [100, 100],
  ]);
  assert.ok(isOrthogonal(moved.points));

  // Snap to end X when within threshold (9px)
  const snapped = moveElbowSegment(start, 1, 94, 50, 9);
  assert.deepEqual(snapped.points[1], [100, 0]);
  assert.deepEqual(snapped.points[2], [100, 100]);
  const cleaned = normalizeOrthogonalPoints(snapped.points);
  assert.deepEqual(cleaned, [
    [0, 0],
    [100, 0],
    [100, 100],
  ]);

  // 2-point horizontal elbow expands into a 4-point bracket when dragged vertically
  const expanded = moveElbowSegment(
    [
      [0, 0],
      [100, 0],
    ],
    0,
    50,
    40,
    9,
  );
  assert.equal(expanded.segIndex, 1);
  assert.deepEqual(expanded.points, [
    [0, 0],
    [0, 40],
    [100, 40],
    [100, 0],
  ]);

  // Elbow arrow only exposes start/end vertex handles
  const el = {
    ...createElement("arrow", 0, 0, { ...DEFAULT_STYLE, arrowType: "elbow" }),
    points: start,
  };
  assert.equal(hitPoint(el, 50, 0, 1), -1);
  assert.equal(hitPoint(el, 0, 0, 1), 0);
  assert.equal(hitPoint(el, 100, 100, 1), 3);
  assert.equal(hitMidpoint(el, 50, 50, 1), 1);
});

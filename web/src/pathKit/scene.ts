// Ported faithfully from kit/scene.mjs. Only numbers, booleans and fixed geometry enter SVG.
import { OhThemeKey } from "./path";

export function organicGraph() {
  const u = 25 * Math.sqrt(3);
  const atoms = [
    [0, -50],
    [u, -25],
    [u, 25],
    [0, 50],
    [-u, 25],
    [-u, -25],
    [2 * u, 50],
    [2 * u, 100],
    [u, 125],
    [0, 100],
  ];
  const first = [0, 1, 2, 3, 4, 5];
  const second = [2, 6, 7, 8, 9, 3];
  const doubles = [
    [5, 0, 0, 0],
    [1, 2, 0, 0],
    [3, 4, 0, 0],
    [6, 7, u, 75],
    [8, 9, u, 75],
  ];
  return { atoms, first, second, doubles };
}

export const themeKeys: readonly OhThemeKey[] = Object.freeze([
  "base",
  "inorganic",
  "physical",
  "organic",
  "analytical",
  "biochemistry",
]);

export function sceneSVG(
  theme: OhThemeKey | string | null | undefined,
  width: number,
  height: number,
  { reduced = true, reveal = false } = {}
): string {
  const s = theme ? themeKeys.indexOf(theme as OhThemeKey) : -1;
  if (s < 0) return "";
  if (![width, height].every(Number.isFinite)) return "";
  if (width <= 0 || height <= 0) return "";
  const w = width;
  const h = height;
  const reduce = { matches: Boolean(reduced) };
  const switchSection = Boolean(reveal) && !reduced;
  const half = w / 2;
  const free = Math.max(0, half - 285);
  const mobile = Math.min(1.38, w / 390, h / 560);
  const U = Math.min(1.84, mobile + free / 550);
  const X = (amount: number) => free + amount * mobile;
  const css = (c: string) => (c[0] === "#" || c === "none" ? c : "var(--" + c + ")");
  const p = (d: string, c: string, o = 1) =>
    '<path d="' + d + '" fill="' + css(c) + '" opacity="' + o + '"/>';
  const line = (d: string, c: string, sw = 2, o = 1) =>
    '<path d="' +
    d +
    '" fill="none" stroke="' +
    css(c) +
    '" stroke-width="' +
    sw +
    '" stroke-linecap="round" stroke-linejoin="round" opacity="' +
    o +
    '"/>';
  const g = (v: string, content: string, attr = "") =>
    '<g transform="' + v + '" ' + attr + ">" + content + "</g>";
  const circ = (x: number, y: number, r: number, c: string, o = 1) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="' +
    r +
    '" fill="' +
    css(c) +
    '" opacity="' +
    o +
    '"/>';
  const place = (
    x: number,
    y: number,
    scale: number,
    ang: number,
    content: string,
    op = 1
  ) =>
    g(
      "translate(" + x + " " + y + ") rotate(" + ang + ") scale(" + scale + ")",
      content,
      'opacity="' + op + '"'
    );
  const glint = (x: number, y: number, size: number, delay = 0) =>
    place(
      x,
      y,
      size,
      0,
      '<path class="glint" style="animation-delay:-' +
        delay +
        's" d="M0 -1Q.1 -.13 .83 0Q.1 .13 0 1Q-.1 .13 -.83 0Q-.1 -.13 0 -1" fill="#fff"/>'
    );
  const poly = (xy: number[][], c: string, o = 1) =>
    p("M" + xy.map((pair) => pair.join(" ")).join("L") + "Z", c, o);
  const rock = (
    x: number,
    y: number,
    H: number,
    W: number,
    angle: number,
    variant = 0,
    op = 1
  ) => {
    const [a, b, c, cap] = [
      ["land", "shadow", "haze", "#fff"],
      ["sun", "land", "sky", "#fff"],
      ["haze", "land", "sky", "#fff"],
    ][variant];
    let t = poly(
      [
        [-26, 14],
        [-29, -71],
        [0, -100],
        [27, -77],
        [24, 14],
      ],
      a
    );
    t += p("M-29 -71L-7 -61L-3 14H-26Z", b) + p("M-7 -61L27 -77L24 14H-3Z", a);
    t +=
      p("M0 -100L27 -77L-7 -61Z", cap, 0.85) + p("M-29 -71L0 -100L-7 -61Z", c);
    t +=
      p("M-7 -61L-2 -63L-3 14Z", "#fff", 0.67) +
      p("M27 -77L24 14L10 -7Z", c, 0.62);
    return g(
      "translate(" +
        x +
        " " +
        y +
        ") rotate(" +
        angle +
        ") scale(" +
        W / 56 +
        " " +
        H / 100 +
        ")",
      t,
      'opacity="' + op + '"'
    );
  };

  function minerals(r: number): [string, string] {
    let a = "";
    let b = "";
    const D = X(r ? 67 : 59);
    const wide = Math.min(1, free / 250);
    const z = D * 0.77 + (1 - wide) * 20 * mobile;
    const top = r ? 0.41 : 0.28;
    const mid = h * (r ? 0.52 : 0.68);
    a += poly(
      [
        [-5, -38],
        [D * (r ? 0.43 : 1.04), -38],
        [D * (r ? 0.28 : 0.65), h * top * 0.39],
        [D * 0.08, h * top],
        [-5, mid],
      ],
      "haze"
    );
    a += poly(
      [
        [-5, -38],
        [D * (r ? 0.43 : 1.04), -38],
        [D * (r ? 0.28 : 0.65), h * top * 0.39],
        [-5, h * top * 0.67],
      ],
      "land",
      0.36
    );
    a += poly(
      [
        [-5, mid - h * 0.34],
        [D * 0.35, mid - h * 0.2],
        [D * 0.28, mid],
        [D * 0.77, h * 0.9],
        [D + 40 * U, h + 20],
        [-5, h + 30],
      ],
      "haze",
      0.78
    );
    a += poly(
      [
        [-5, mid - h * 0.34],
        [D * 0.35, mid - h * 0.2],
        [D * 0.28, mid],
        [-5, mid + h * 0.14],
      ],
      "land",
      0.33
    );
    a += poly(
      [
        [-5, mid + h * 0.04],
        [D * 0.28, mid],
        [D * 0.77, h * 0.9],
        [-5, h * 0.78],
      ],
      "land",
      0.41
    );
    a += poly(
      [
        [-5, h * 0.83],
        [D * 0.77, h * 0.9],
        [D + 40 * U, h + 22],
        [-5, h + 22],
      ],
      "land",
      0.58
    );
    if (free > 50) {
      const u = Math.min(free, h * 0.77);
      a += rock(
        0.11 * free,
        h + 20,
        h * (r ? 0.77 : 0.6),
        u * 0.37,
        r ? 8 : 11,
        2,
        0.81
      );
      a += rock(
        0.42 * free,
        h + 32,
        h * (r ? 0.49 : 0.66),
        u * 0.31,
        r ? 7 : 13,
        2,
        0.94
      );
    }
    const floor = h + 12;
    const scale = Math.min(D + (1 - wide) * 24 * mobile, h * 0.69);
    const r1 = Math.min(h * 0.6, scale * (r ? 1.06 : 0.86) + 52 * mobile);
    const r2 = Math.min(h * 0.44, scale * (r ? 0.61 : 0.79) + 35 * mobile);
    b += rock(
      z * (r ? 0.11 : 0.14),
      floor,
      r1,
      Math.min(0.5 * scale, r1 * 0.45),
      r ? -3 + 6 * (1 - wide) : 5,
      0
    );
    b += rock(
      z * (r ? 0.27 : 0.06),
      floor,
      r2,
      Math.min(scale * 0.4, r2 * 0.43),
      r ? 16 : 31,
      1
    );
    b += rock(
      z * (r ? 0.52 : 0.35),
      floor,
      Math.min(h * 0.285, scale * 0.43 + 34 * mobile),
      scale * 0.25,
      r ? 35 : 0,
      0
    );
    b += poly(
      [
        [-2, h - 21 * U],
        [z * 0.35, h - 26 * U],
        [z * 0.93, h - 14 * U],
        [z + 125 * U, h + 19],
        [-2, h + 30],
      ],
      "land"
    );
    b += poly(
      [
        [-2, h - 21 * U],
        [z * 0.35, h - 26 * U],
        [z * 0.93, h - 14 * U],
        [z * 0.65, h + 34],
        [-2, h + 31],
      ],
      "shadow",
      0.67
    );
    b += poly(
      [
        [z * 0.35, h - 26 * U],
        [z * 0.93, h - 14 * U],
        [z * 0.66, h - 11 * U],
      ],
      "sun"
    );
    function chip(x: number, y: number, sc: number, rot: number, c: string) {
      return place(
        x,
        y,
        sc,
        rot,
        p("M-9 -2L0 -17L9 0L0 16Z", c) +
          p("M0 -17L9 0L0 16L-2 -1Z", "#fff", 0.48)
      );
    }
    a += chip(
      free * 0.81 + 31 * mobile,
      h * (r ? 0.32 : 0.37),
      0.82 * U,
      r ? 23 : -20,
      "land"
    );
    a += chip(free * 0.7 + 14 * mobile, h * (r ? 0.41 : 0.68), 0.48 * U, -11, "land");
    a += chip(
      free * 0.84 + 65 * mobile,
      h * (r ? 0.72 : 0.064),
      0.55 * U,
      22,
      "haze"
    );
    if (free > 40)
      a += chip(
        (r ? 0.42 : 0.5) * free,
        h * (r ? 0.12 : 0.29),
        1.05 * U,
        r ? -16 : 13,
        "land"
      );
    return [a, b];
  }

  function field(r: number): [string, string] {
    let a = "";
    let b = "";
    const D = free * 0.86 + 51 * mobile;
    const E = D * 0.65;
    const yr = h * (r ? 0.43 : 0.61);
    const m = Math.min(h * 0.45, 110 * mobile + free * 0.55);
    const curl =
      "M-10 -40H" +
      D +
      " C" +
      D * 1.1 +
      " " +
      h * 0.17 +
      " " +
      -0.08 * D +
      " " +
      h * 0.16 +
      " " +
      D * 0.21 +
      " " +
      yr +
      " S" +
      D * 0.46 +
      " " +
      (h - m * 0.54) +
      " " +
      (D + 64 * U) +
      " " +
      (h + 25) +
      " H-10Z";
    a += p(curl, "haze");
    a += p(
      "M-8 -36H" + E + " Q" + E * 0.7 + " " + h * 0.12 + " -8 " + h * 0.26 + "Z",
      "land",
      0.55
    );
    a += p(
      "M-5 " +
        yr +
        " Q" +
        D * 0.6 +
        " " +
        (h - 50) +
        " " +
        D * 1.42 +
        " " +
        (h + 30) +
        " H-5Z",
      "land",
      0.54
    );
    const low = (x: number, y: number) =>
      "M-4 " +
      (h - y) +
      " C" +
      x * 0.42 +
      " " +
      (h - y * 1.12) +
      " " +
      x * 0.62 +
      " " +
      (h - 26 * U) +
      " " +
      x +
      " " +
      (h - 22 * U) +
      " S" +
      (x + 112 * U) +
      " " +
      (h + 12) +
      " " +
      (x + 167 * U) +
      " " +
      (h + 25) +
      "V" +
      (h + 40) +
      "H-4Z";
    b +=
      p(low(D * 0.91, m * (r ? 0.91 : 1.04)), "land") +
      p(low(D * 0.8, m * (r ? 0.56 : 0.7)), "shadow", 0.85);
    const bubble = (x: number, y: number, radius: number, fill = "land", op = 1) =>
      place(
        x,
        y,
        radius * 0.01,
        0,
        circ(0, 0, 100, fill) +
          circ(-6, -8, 87, "sky", 0.6) +
          line("M-59 -24Q-52 -47 -23 -59", "#fff", 12, 0.9) +
          circ(1, -64, 6, "#fff"),
        op
      );

    if (s === 0) {
      a +=
        bubble(D * 0.18, h * (r ? 0.31 : 0.21), Math.min(D * 0.37, h * 0.2)) +
        bubble(D * 0.49, h * (r ? 0.4 : 0.32), D * 0.12, "sun") +
        bubble(D * 0.06, h * (r ? 0.62 : 0.72), D * 0.24);
      a +=
        bubble(D * 0.77, h * 0.13, D * 0.11) +
        bubble(D * 0.44, h * 0.73, D * 0.07, "shadow");
      b +=
        bubble(D * 0.08, h - m * 0.77, D * 0.43, "sun") +
        bubble(D * 0.78, h - m * 0.51, D * 0.18);
      b += bubble(D * 1.2, h - 23 * mobile, D * 0.14, "sun");
    }
    if (s === 2) {
      const atom = (
        x: number,
        y: number,
        k: number,
        tilt: number,
        opacity: number
      ) => {
        let rings = "";
        let points = "";
        const el = (rx: number, ry: number, c: string, sw: number, alpha: number) =>
          '<ellipse rx="' +
          rx +
          '" ry="' +
          ry +
          '" stroke="' +
          css(c) +
          '" fill="none" stroke-width="' +
          sw +
          '" opacity="' +
          alpha +
          '"/>';
        for (let j = 0; j < 3; j++) {
          const angle = j * 60 + 32;
          rings += g("rotate(" + angle + ")", el(52, 17, "land", 3.3, 1));
          const phi = [0.18, 2.4, 3.54][j];
          const ax = 52 * Math.cos(phi);
          const ay = 17 * Math.sin(phi);
          const bead = circ(0, 0, 5.2, "#fff") + circ(0, 0, 3.4, "shadow", 0.84);
          const motion =
            '<animateMotion dur="' +
            (r ? 21 : 24) +
            's" begin="-3s" path="M52 0 A52 17 0 1 1 -52 0 A52 17 0 1 1 52 0" repeatCount="indefinite"/>';
          const moving = j === 0 && opacity > 0.9 && !reduce.matches;
          points += g(
            "rotate(" + angle + ")",
            moving
              ? "<g>" + bead + motion + "</g>"
              : g("translate(" + ax + " " + ay + ")", bead)
          );
        }
        return place(
          x,
          y,
          k,
          tilt,
          rings +
            circ(0, 0, 10, "land") +
            circ(-2, -2, 6, "#fff", 0.82) +
            points,
          opacity
        );
      };
      const size = Math.min(0.94 * mobile + free / 165, h / 304, 3.28);
      const center = free * 0.46 + mobile * 5;
      a += atom(center, h * (r ? 0.225 : 0.378), size, r ? -13 : 12, 0.92);
      if (free < 160)
        a += atom(
          center * 0.78,
          h * (r ? 0.66 : 0.786),
          size * 0.62,
          r ? 8 : -18,
          0.69
        );
      const arc = (cy: number, radius: number, bend: number) => {
        const x = -radius + D * 0.46;
        return g(
          "translate(" + x + " " + cy + ") rotate(" + bend + ")",
          '<ellipse rx="' +
            radius +
            '" ry="' +
            radius * 2.35 +
            '" stroke="' +
            css("land") +
            '" stroke-width="' +
            U * 1.9 +
            '" opacity=".8" fill="none"/>' +
            circ(radius, 0, 4.6 * U, "#fff") +
            circ(radius, 0, 2.5 * U, "shadow", 0.62)
        );
      };
      a += arc(
        h * (r ? 0.454 : 0.117),
        Math.min(D * 0.98, h * 0.27),
        r ? 16 : -24
      );
      b += p(
        "M-6 " +
          (h - m * 0.52) +
          " Q" +
          D * 0.46 +
          " " +
          (h - m * 0.09) +
          " " +
          D * 1.03 +
          " " +
          (h - 18) +
          " T" +
          (D + 114 * U) +
          " " +
          (h + 24) +
          "H-6Z",
        "sun",
        0.8
      );
      b += line(
        "M-6 " +
          (h - m * 0.52) +
          " Q" +
          D * 0.46 +
          " " +
          (h - m * 0.09) +
          " " +
          D * 1.03 +
          " " +
          (h - 18) +
          " T" +
          (D + 114 * U) +
          " " +
          (h + 24),
        "#fff",
        2.4 * U,
        0.86
      );
      b +=
        circ(D * 0.42, h - m * 0.52, U * 5, "#fff", 0.87) +
        circ(D * 0.76, h - m * 0.32, U * 3, "#fff", 0.85);
    }
    if (s === 3) {
      const { atoms, first, second, doubles } = organicGraph();
      const molecule = (
        x: number,
        y: number,
        rad: number,
        angle: number,
        ink: string,
        alpha: number,
        fused: boolean
      ) => {
        const path = (ids: number[]) =>
          "M" + ids.map((i) => atoms[i].join(" ")).join("L");
        let body = p(path(first) + "Z", ink, alpha);
        if (fused)
          body += p(
            path(second) + "Z",
            ink === "shadow" ? "sun" : ink,
            ink === "shadow" ? 0.45 : alpha + 0.03
          );
        body += line(path(first) + "Z" + (fused ? path(second) : ""), ink, 4);
        for (const [i, j, ox, oy] of doubles.slice(0, fused ? 5 : 3)) {
          const inner = (id: number) =>
            [
              ox + (atoms[id][0] - ox) * 0.74,
              oy + (atoms[id][1] - oy) * 0.74,
            ].join(" ");
          body += line("M" + inner(i) + "L" + inner(j), ink, 3);
        }
        return place(x, y, rad / 50, angle, body);
      };
      const z = Math.min(D * 0.54, 135, h * 0.134);
      const cx = D * 0.085;
      const cy = h * (r ? 0.2 : 0.37);
      const bottom = h - m * 0.58;
      const mid = h * (r ? 0.62 : 0.72);
      a += molecule(cx, cy, z, 0, "land", 0.12, true);
      if (
        mid - 0.7 * z > cy + 2.55 * z + 10 &&
        mid + 0.7 * z < bottom - 1.08 * z - 28
      )
        a += molecule(D * 0.08, mid, z * 0.63, 30, "land", 0.4, false);
      b += molecule(D * 0.05, bottom, z, -15, "shadow", 0.18, true);
    }
    if (s === 4) {
      const drop = (x: number, y: number, k: number, op: number) =>
        place(
          x,
          y,
          k,
          0,
          p(
            "M0 -12C-1 -8 -7 -1 -7 3A7 7 0 0 0 7 3C7 -1 1 -8 0 -12Z",
            "land"
          ) + line("M-4 3Q-4 5 -2 6", "#fff", 1.8),
          op
        );
      const flask = (x: number, y: number, k: number, tilt: number) => {
        const outline =
          "M-14 -64H14V-55H10V-21L41 34Q47 47 34 47H-34Q-47 47 -41 34L-10 -21V-55H-14Z";
        const fluid = "M-22 8Q-12 2 -1 7T22 8L37 35Q40 43 33 43H-33Q-40 43 -37 35Z";
        let glass =
          p(outline, "#fff", 0.43) +
          line(outline, "land", 3.6) +
          line("M-10 -55H10", "land", 3);
        glass +=
          p(fluid, "land", 0.95) +
          line("M-22 8Q-12 2 -1 7T22 8", "#fff", 2.7, 0.88);
        glass += line(
          "M-10 -10H-3M-16 0H-7M-22 11H-15M-28 22H-16M-33 33H-26",
          "#fff",
          2.7
        );
        glass +=
          circ(12, 21, 4, "#fff", 0.74) +
          circ(6, 33, 2.6, "#fff", 0.63) +
          circ(3, -1, 3, "land", 0.84);
        return place(x, y, k, tilt, glass, 0.92);
      };
      const cylinder = (x: number, y: number, k: number, tilt: number) => {
        const outline = "M-18 -62H18V-54H15V37Q15 53 0 53T-15 37V-54H-18Z";
        let glass =
          p(outline, "#fff", 0.48) +
          line(outline, "land", 3.3) +
          line("M-15 -54H15", "land", 3);
        glass += p(
          "M-11 -7Q-5 -3 0 -6T11 -7V37Q11 49 0 49T-11 37Z",
          "land",
          0.82
        );
        for (let j = 0; j < 8; j++)
          glass += line(
            "M13 " + (-43 + j * 10) + "h" + (j % 2 ? -6 : -10),
            j < 4 ? "land" : "#fff",
            2.35
          );
        glass += circ(-5, 12, 2.5, "#fff") + circ(-1, 32, 3, "#fff", 0.83);
        return place(x, y, k, tilt, glass, 0.91);
      };
      const size = Math.min(mobile + free / 161, h / 387, 2.52);
      const mid = free * 0.46 + mobile * 8;
      if (r) {
        a += cylinder(mid + 7 * mobile, h * 0.276, size, -15);
        a += drop(
          mid + 7 * mobile - size * 16,
          h * 0.276 - size * 81,
          size * 0.68,
          0.95
        );
        a += flask(mid, h * 0.683, 0.83 * size, 9);
        a += drop(mid + size * 8, h * 0.683 - size * 72, size * 0.51, 0.92);
      } else {
        const lip = h * 0.352 - size * 63;
        const x = mid + size * 5;
        a += place(
          x,
          lip - size * 52,
          size,
          0,
          p("M-8 -130H8V-8L2 5H-2L-8 -8Z", "#fff", 0.54) +
            line("M-8 -130V-8L-2 5H2L8 -8V-130", "land", 3) +
            line("M-5 -18H5M-5 -29H2M-5 -40H5M-5 -51H2", "land", 2.5)
        );
        const drip = drop(x, lip - size * 23, size * 0.72, 1);
        a += reduce.matches
          ? drip
          : "<g>" +
            drip +
            '<animateTransform attributeName="transform" type="translate" values="0 ' +
            -size * 21 +
            ";0 " +
            -size * 21 +
            ";0 " +
            size * 14 +
            ";0 " +
            size * 14 +
            '" keyTimes="0;.48;.76;1" dur="5s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;.35;.66;.76;1" dur="5s" repeatCount="indefinite"/></g>';
        a += flask(mid, h * 0.352, size, 4);
        a += cylinder(mid, h * 0.735, size * 0.81, 18);
      }
      b += p(
        "M-4 " +
          (h - m * 0.58) +
          " C" +
          D * 0.46 +
          " " +
          (h - m * 0.24) +
          " " +
          D * 0.92 +
          " " +
          (h - 6) +
          " " +
          D * 1.4 +
          " " +
          (h - 14) +
          " L" +
          (D * 1.72 + 54 * U) +
          " " +
          (h + 22) +
          "H-4Z",
        "sun",
        0.84
      );
      b +=
        bubble(0.34 * D, h - m * 0.69, 10 * U, "land") +
        bubble(0.68 * D, h - m * 0.43, 5 * U, "sun");
    }
    if (s === 5) {
      const z = Math.min(110, D * 0.4);
      const len = h / 3;
      const cx = D * 0.18;
      let l = "";
      let ribbon = "";
      let f = "";
      for (let i = 0; i < 4; i++) {
        const y = i * len - (r ? 0.53 : 0.19) * len;
        const q = i % 2 ? 1 : -1;
        l +=
          "M" +
          cx +
          " " +
          y +
          "q" +
          z * 2 * q +
          " " +
          len * 0.5 +
          " 0 " +
          len;
        ribbon +=
          "M" +
          cx +
          " " +
          y +
          "q" +
          -z * 2 * q +
          " " +
          len * 0.5 +
          " 0 " +
          len;
        for (let j = 1; j <= 7; j++) {
          const n = j / 8;
          const v = 4 * z * n * (1 - n);
          f += line(
            "M" + (cx - v) + " " + (y + len * n) + "h" + 2 * v,
            "land",
            4 * U
          );
        }
      }
      a += f + line(l, "land", 10 * U) + line(ribbon, "#fff", 9 * U, 0.9);
      b +=
        circ(D * 0.3, h - m * 0.35, D * 0.33, "sun", 0.72) +
        bubble(D * 0.75, h - m * 0.67, 12 * U);
    }
    return [a, b];
  }

  let far = "";
  let near = "";
  for (let r = 0; r < 2; r++) {
    let [a, b] = s === 1 ? minerals(r) : field(r);
    const tr = r ? "translate(" + w + " 0) scale(-1 1)" : "translate(0 0)";
    a +=
      glint(X(r ? 72 : 31), h * (r ? 0.095 : 0.45), 10 * U, r ? 3 : 1.5) +
      glint(X(r ? 23 : 81), h * (r ? 0.685 : 0.21), 7 * U, r ? 1 : 4.5);
    b += glint(
      X(39),
      h - (r ? 77 : 61) * mobile - free * 0.16,
      10 * U,
      r ? 2.3 : 5.7
    );
    if (free > 30) a += glint(free * 0.4, h * 0.13, 11 * U, r ? 3 : 1);
    far += g(tr, a);
    near += g(tr, b);
  }
  return (
    '<svg viewBox="0 0 ' +
    w +
    " " +
    h +
    '" class="' +
    (switchSection ? "reveal" : "") +
    '" preserveAspectRatio="none"><g class="far">' +
    far +
    '</g><g class="near">' +
    near +
    "</g></svg>"
  );
}

export interface AttachedScene {
  update(key: OhThemeKey | null): void;
  destroy(): void;
}

export function attachScene(
  host: HTMLElement,
  scroller: HTMLElement,
  initialTheme: OhThemeKey | null
): AttachedScene {
  let theme: OhThemeKey | null = initialTheme;
  let last = "";
  let frame = 0;
  let previous: OhThemeKey | null | undefined;

  function drift() {
    frame = 0;
    const bottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    host.style.setProperty("--drift", (11 * Math.sin(bottom / 420)).toFixed(1) + "px");
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(drift);
  }

  function paint() {
    if (!theme) {
      host.replaceChildren();
      last = "";
      previous = null;
      return;
    }
    const w = scroller.clientWidth;
    const h = scroller.clientHeight;
    const key = [theme, w, h].join("/");
    if (!w || !h || last === key) return;
    const raw = sceneSVG(theme, w, h, {
      reduced: false,
      reveal: previous !== undefined && previous !== null && previous !== theme,
    });
    if (!raw) {
      host.replaceChildren();
      return;
    }
    const xml = new DOMParser().parseFromString(
      raw.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '),
      "image/svg+xml"
    );
    if (xml.documentElement.localName !== "svg") return;
    host.replaceChildren(document.importNode(xml.documentElement, true));
    last = key;
    previous = theme;
    schedule();
  }

  host.setAttribute("aria-hidden", "true");
  paint();
  const observer = new ResizeObserver(paint);
  observer.observe(scroller);
  scroller.addEventListener("scroll", schedule, { passive: true });

  return {
    update(key: OhThemeKey | null) {
      theme = key;
      paint();
      schedule();
    },
    destroy() {
      observer.disconnect();
      scroller.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
      host.replaceChildren();
      host.style.removeProperty("--drift");
    },
  };
}

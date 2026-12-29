import { useEffect, useId, useRef } from "react";
import { OhThemeKey } from "../pathKit/path";
import { organicGraph, sceneSVG } from "../pathKit/scene";

export type VtSectionKey =
  | "general"
  | "inorganic"
  | "physical"
  | "organic"
  | "analytical"
  | "biochem_polymers"
  | "real";

export function lessonIdToSectionKey(lessonId: string): VtSectionKey {
  if (lessonId.includes(":inorganic:")) return "inorganic";
  if (lessonId.includes(":physical:")) return "physical";
  if (lessonId.includes(":organic:")) return "organic";
  if (lessonId.includes(":analytical:")) return "analytical";
  if (lessonId.includes(":biochem")) return "biochem_polymers";
  if (lessonId.includes(":general:")) return "general";
  if (lessonId.startsWith("bank:inorg")) return "inorganic";
  if (lessonId.startsWith("bank:org")) return "organic";
  if (lessonId.startsWith("bank:phys")) return "physical";
  if (lessonId.startsWith("bank:analyt")) return "analytical";
  if (lessonId.startsWith("bank:bio")) return "biochem_polymers";
  return "general";
}

function sectionKeyToOhTheme(sectionKey: VtSectionKey): OhThemeKey {
  switch (sectionKey) {
    case "inorganic":
      return "inorganic";
    case "physical":
      return "physical";
    case "organic":
    case "real":
      return "organic";
    case "analytical":
      return "analytical";
    case "biochem_polymers":
      return "biochemistry";
    case "general":
    default:
      return "base";
  }
}

/**
 * Hero artwork for Valent v4 task sheet across ALL sections.
 * Inorganic keeps the approved crystal cluster/facet/star artwork;
 * every other section uses a matching soft pastel geometric illustration
 * inspired directly by pathKit/scene.ts (unique SVG IDs per instance).
 */
export function VtHeroArt({ sectionKey }: { sectionKey: VtSectionKey }) {
  const uid = useId().replace(/:/g, "");
  const starId = `vt-star-${uid}`;
  const facetId = `vt-facet-${uid}`;

  if (sectionKey === "inorganic") {
    return (
      <svg
        className="vt-heroart"
        viewBox="0 0 310 188"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <path
            id={starId}
            d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
            fill="currentColor"
          />
          <g id={facetId}>
            <path fill="#79d8bb" d="M0 0L-31 -103 -8 -157 23 -120 35 -17Z" />
            <path fill="#c6f4cf" d="M0 0L-31 -103 -10 -95Z" />
            <path fill="#f3fff0" d="M-31 -103L-8 -157 -10 -95Z" />
            <path fill="#abebce" d="M-10 -95L-8 -157 23 -120Z" />
            <path fill="#53c5a7" d="M-10 -95L23 -120 35 -17Z" />
          </g>
        </defs>
        <path
          d="M28 148Q19 89 99 97C154 97 164 5 241 10Q313 20 285 92L304 157Z"
          fill="#abeac9"
        />
        <ellipse cx="176" cy="158" rx="120" ry="11" fill="#96d9b8" />
        <use href={`#${facetId}`} transform="translate(200 154) rotate(34) scale(.8)" />
        <use href={`#${facetId}`} transform="translate(128 157) rotate(-35) scale(.61)" />
        <use href={`#${facetId}`} transform="translate(162 164) rotate(7) scale(.96)" />
        <use href={`#${facetId}`} transform="translate(140 165) rotate(-13) scale(.58)" />
        <use href={`#${facetId}`} transform="translate(193 162) rotate(59) scale(.53)" />
        <use href={`#${facetId}`} transform="translate(96 161) rotate(-60) scale(.32)" />
        <g color="#ffffff">
          <use className="vt-glint" style={{ animationDelay: "-1.2s" }} href={`#${starId}`} transform="translate(95 62) scale(1.1)" />
          <use className="vt-glint" style={{ animationDelay: "-3.3s" }} href={`#${starId}`} transform="translate(256 46) scale(1.3)" />
          <use className="vt-glint" style={{ animationDelay: "-4.9s" }} href={`#${starId}`} transform="translate(64 114) scale(.75)" />
        </g>
      </svg>
    );
  }

  if (sectionKey === "organic" || sectionKey === "real") {
    const { atoms, first, second, doubles } = organicGraph();
    const ringPath = (ids: number[]) =>
      "M" + ids.map((i) => atoms[i].join(" ")).join("L") + "Z";
    const innerLine = (i: number, j: number, ox: number, oy: number) => {
      const x1 = ox + (atoms[i][0] - ox) * 0.74;
      const y1 = oy + (atoms[i][1] - oy) * 0.74;
      const x2 = ox + (atoms[j][0] - ox) * 0.74;
      const y2 = oy + (atoms[j][1] - oy) * 0.74;
      return `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
    };

    return (
      <svg
        className="vt-heroart"
        viewBox="0 0 310 188"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <path
            id={starId}
            d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
            fill="currentColor"
          />
        </defs>
        <path
          d="M34 152Q24 94 108 100C160 100 172 10 246 14Q312 22 288 94L304 158Z"
          fill="#dcd4fa"
        />
        <ellipse cx="178" cy="160" rx="116" ry="10" fill="#c7b9f4" />
        {/* Secondary background benzene ring */}
        <g className="vt-float-slow">
          <g transform="translate(106 106) rotate(24) scale(0.56)" opacity="0.55">
            <path d={ringPath(first)} fill="#f6cbfd" fillOpacity="0.45" stroke="#9d89e7" strokeWidth="7" strokeLinejoin="round" />
            {doubles.slice(0, 3).map(([i, j, ox, oy], idx) => (
              <path key={idx} d={innerLine(i, j, ox, oy)} stroke="#9d89e7" strokeWidth="5" strokeLinecap="round" />
            ))}
          </g>
        </g>
        {/* Primary fused naphthalene rings */}
        <g className="vt-float-a">
          <g transform="translate(174 86) rotate(-14) scale(0.68)">
            <path d={ringPath(first)} fill="#c7b9f4" fillOpacity="0.55" stroke="#856ad4" strokeWidth="6.5" strokeLinejoin="round" />
            <path d={ringPath(second)} fill="#f6cbfd" fillOpacity="0.55" stroke="#856ad4" strokeWidth="6.5" strokeLinejoin="round" />
            {doubles.map(([i, j, ox, oy], idx) => (
              <path key={idx} d={innerLine(i, j, ox, oy)} stroke="#7358c4" strokeWidth="4.6" strokeLinecap="round" />
            ))}
          </g>
        </g>
        <g color="#ffffff">
          <use className="vt-glint" style={{ animationDelay: "-1.2s" }} href={`#${starId}`} transform="translate(92 56) scale(1.05)" />
          <use className="vt-glint" style={{ animationDelay: "-3.3s" }} href={`#${starId}`} transform="translate(262 44) scale(1.25)" />
          <use className="vt-glint" style={{ animationDelay: "-4.9s" }} href={`#${starId}`} transform="translate(64 116) scale(.7)" />
        </g>
      </svg>
    );
  }

  if (sectionKey === "physical") {
    return (
      <svg
        className="vt-heroart"
        viewBox="0 0 310 188"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <path
            id={starId}
            d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
            fill="currentColor"
          />
        </defs>
        <path
          d="M32 152Q22 96 106 100C160 100 172 10 246 14Q312 22 288 94L304 158Z"
          fill="#c2e8fc"
        />
        <ellipse cx="178" cy="160" rx="116" ry="10" fill="#94d8fc" />
        <g className="vt-float-a">
          <g transform="translate(178 96) rotate(-8)">
            {[32, 92, 152].map((ang, i) => (
              <ellipse
                key={ang}
                rx="66"
                ry="21"
                transform={`rotate(${ang})`}
                fill="none"
                stroke={i === 1 ? "#63afe9" : "#4298db"}
                strokeWidth="4.5"
                strokeOpacity="0.88"
              />
            ))}
            <circle cx="0" cy="0" r="14" fill="#63afe9" />
            <circle cx="-3" cy="-3" r="7" fill="#ffffff" fillOpacity="0.78" />
            {[
              { ang: 32, r: 7, fill: "#ffffff", stroke: "#3c92d4", sw: 3, dur: "9s", begin: "-1.5s", rev: false },
              { ang: 92, r: 6, fill: "#93edea", stroke: "#3c92d4", sw: 2.5, dur: "12s", begin: "-5s", rev: true },
              { ang: 152, r: 5.5, fill: "#ffffff", stroke: "#63afe9", sw: 2.5, dur: "15s", begin: "-9s", rev: false },
            ].map((e) => (
              <g key={e.ang} transform={`rotate(${e.ang})`}>
                <g>
                  <circle
                    className="vt-hero-electron"
                    cx="0"
                    cy="0"
                    r={e.r}
                    fill={e.fill}
                    stroke={e.stroke}
                    strokeWidth={e.sw}
                  />
                  <animateMotion
                    dur={e.dur}
                    begin={e.begin}
                    path="M66 0 A66 21 0 1 1 -66 0 A66 21 0 1 1 66 0"
                    repeatCount="indefinite"
                    {...(e.rev ? { keyPoints: "1;0", keyTimes: "0;1", calcMode: "linear" } : {})}
                  />
                </g>
              </g>
            ))}
          </g>
        </g>
        <g color="#ffffff">
          <use className="vt-glint" style={{ animationDelay: "-1.2s" }} href={`#${starId}`} transform="translate(94 58) scale(1.05)" />
          <use className="vt-glint" style={{ animationDelay: "-3.3s" }} href={`#${starId}`} transform="translate(262 46) scale(1.25)" />
          <use className="vt-glint" style={{ animationDelay: "-4.9s" }} href={`#${starId}`} transform="translate(68 122) scale(.7)" />
        </g>
      </svg>
    );
  }

  if (sectionKey === "analytical") {
    return (
      <svg
        className="vt-heroart"
        viewBox="0 0 310 188"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <path
            id={starId}
            d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
            fill="currentColor"
          />
        </defs>
        <path
          d="M32 152Q22 96 106 100C160 100 172 10 246 14Q312 22 288 94L304 158Z"
          fill="#bcf0eb"
        />
        <ellipse cx="178" cy="160" rx="116" ry="10" fill="#86ddd2" />
        {/* Graduated cylinder */}
        <g transform="translate(122 104) rotate(-8) scale(0.88)">
          <path d="M-18 -62H18V-54H15V37Q15 53 0 53T-15 37V-54H-18Z" fill="#ffffff" fillOpacity="0.65" stroke="#2c9e9a" strokeWidth="4" strokeLinejoin="round" />
          <path d="M-11 -6Q-5 -2 0 -5T11 -6V37Q11 49 0 49T-11 37Z" fill="#6ad4c5" fillOpacity="0.88" />
          <path d="M13 -36H5M13 -24H8M13 -12H5M13 0H8M13 12H5" stroke="#2c9e9a" strokeWidth="2.8" strokeLinecap="round" />
        </g>
        {/* Erlenmeyer flask */}
        <g transform="translate(202 108) rotate(5) scale(1.02)">
          <path d="M-14 -64H14V-55H10V-21L41 34Q47 47 34 47H-34Q-47 47 -41 34L-10 -21V-55H-14Z" fill="#ffffff" fillOpacity="0.72" stroke="#248f8b" strokeWidth="3.8" strokeLinejoin="round" />
          <path d="M-22 8Q-12 2 -1 7T22 8L37 35Q40 43 33 43H-33Q-40 43 -37 35Z" fill="#49babe" fillOpacity="0.9" />
          <path d="M-22 8Q-12 2 -1 7T22 8" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
          <circle cx="10" cy="24" r="4" fill="#ffffff" fillOpacity="0.75" />
          <circle cx="-6" cy="31" r="2.8" fill="#ffffff" fillOpacity="0.65" />
        </g>
        {/* Drop */}
        <path className="vt-drip" d="M180 28C178 36 169 47 169 53A11 11 0 0 0 191 53C191 47 182 36 180 28Z" fill="#c5f198" stroke="#2c9e9a" strokeWidth="2.5" />
        <g color="#ffffff">
          <use className="vt-glint" style={{ animationDelay: "-1.2s" }} href={`#${starId}`} transform="translate(88 60) scale(1.05)" />
          <use className="vt-glint" style={{ animationDelay: "-3.3s" }} href={`#${starId}`} transform="translate(262 50) scale(1.2)" />
          <use className="vt-glint" style={{ animationDelay: "-4.9s" }} href={`#${starId}`} transform="translate(232 28) scale(.72)" />
        </g>
      </svg>
    );
  }

  if (sectionKey === "biochem_polymers") {
    return (
      <svg
        className="vt-heroart"
        viewBox="0 0 310 188"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <path
            id={starId}
            d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
            fill="currentColor"
          />
        </defs>
        <path
          d="M32 152Q22 96 106 100C160 100 172 10 246 14Q312 22 288 94L304 158Z"
          fill="#ffd3dd"
        />
        <ellipse cx="178" cy="160" rx="116" ry="10" fill="#ffb1c9" />
        {/* Stylized DNA double helix */}
        <g className="vt-float-a">
          <g transform="translate(182 94) rotate(-26)">
            {[-68, -50, -32, -14, 4, 22, 40, 58].map((y, idx) => {
              const amp = Math.sin((y / 68) * Math.PI) * 26;
              return (
                <line
                  key={idx}
                  x1={-amp}
                  y1={y}
                  x2={amp}
                  y2={y}
                  stroke={idx % 2 ? "#ea819f" : "#ffd5a1"}
                  strokeWidth="5.5"
                  strokeLinecap="round"
                />
              );
            })}
            <path d="M0 -84Q52 -42 0 0T0 84" fill="none" stroke="#ea819f" strokeWidth="9" strokeLinecap="round" />
            <path d="M0 -84Q-52 -42 0 0T0 84" fill="none" stroke="#ffffff" strokeWidth="8" strokeLinecap="round" />
          </g>
        </g>
        <circle className="vt-float-slow" cx="110" cy="128" r="14" fill="#ffb1c9" fillOpacity="0.85" />
        <circle className="vt-float-slow" cx="105" cy="123" r="5" fill="#ffffff" fillOpacity="0.7" />
        <g color="#ffffff">
          <use className="vt-glint" style={{ animationDelay: "-1.2s" }} href={`#${starId}`} transform="translate(94 56) scale(1.05)" />
          <use className="vt-glint" style={{ animationDelay: "-3.3s" }} href={`#${starId}`} transform="translate(262 48) scale(1.25)" />
          <use className="vt-glint" style={{ animationDelay: "-4.9s" }} href={`#${starId}`} transform="translate(226 142) scale(.72)" />
        </g>
      </svg>
    );
  }

  // general (warm gold overlapping bubbles)
  return (
    <svg
      className="vt-heroart"
      viewBox="0 0 310 188"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <path
          id={starId}
          d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
          fill="currentColor"
        />
      </defs>
      <path
        d="M32 152Q22 96 106 100C160 100 172 10 246 14Q312 22 288 94L304 158Z"
        fill="#ffe5ae"
      />
      <ellipse cx="178" cy="160" rx="116" ry="10" fill="#ffce7e" />
      {[
        { x: 146, y: 112, r: 34, fill: "#ffdf72", cls: "vt-float-slow" },
        { x: 204, y: 90, r: 44, fill: "#ffce7e", cls: "vt-float-a" },
        { x: 234, y: 132, r: 22, fill: "#f2a344", cls: "vt-float-b" },
        { x: 120, y: 74, r: 17, fill: "#ffce7e", cls: "vt-float-b" },
      ].map((b, i) => (
        <g key={i} className={b.cls}>
          <g transform={`translate(${b.x} ${b.y})`}>
            <circle r={b.r} fill={b.fill} />
            <circle cx={-b.r * 0.08} cy={-b.r * 0.1} r={b.r * 0.85} fill="#fff9eb" fillOpacity="0.48" />
            <path
              d={`M${-b.r * 0.56} ${-b.r * 0.22}Q${-b.r * 0.48} ${-b.r * 0.46} ${-b.r * 0.22} ${-b.r * 0.58}`}
              fill="none"
              stroke="#ffffff"
              strokeWidth={Math.max(3, b.r * 0.13)}
              strokeLinecap="round"
              opacity="0.9"
            />
            <circle cx={b.r * 0.04} cy={-b.r * 0.62} r={Math.max(2, b.r * 0.06)} fill="#ffffff" />
          </g>
        </g>
      ))}
      <g color="#ffffff">
        <use className="vt-glint" style={{ animationDelay: "-1.2s" }} href={`#${starId}`} transform="translate(88 58) scale(1.05)" />
        <use className="vt-glint" style={{ animationDelay: "-3.3s" }} href={`#${starId}`} transform="translate(268 48) scale(1.25)" />
        <use className="vt-glint" style={{ animationDelay: "-4.9s" }} href={`#${starId}`} transform="translate(186 30) scale(.75)" />
      </g>
    </svg>
  );
}

/**
 * Full-viewport decorative landscape rendered behind the white task sheet.
 * Inorganic preserves the approved twin emerald crystals; all other sections reuse
 * the project's authentic pathKit/scene.ts landscapes (naphthalene/benzene rings
 * for Organic/Real, Bohr orbitals for Physical, bubbles for General, glassware for
 * Analytical, DNA helix for Biochem).
 */
export function VtLandArt({ sectionKey }: { sectionKey: VtSectionKey }) {
  const uid = useId().replace(/:/g, "");
  const starId = `vt-lstar-${uid}`;
  const facetId = `vt-lfacet-${uid}`;
  const sceneHostRef = useRef<HTMLDivElement | null>(null);
  const ohTheme = sectionKeyToOhTheme(sectionKey);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const host = sceneHostRef.current;
    if (!host) return;
    const scroller = host.closest<HTMLElement>(".vt-reading");

    let frame = 0;
    const drift = () => {
      frame = 0;
      if (!scroller) return;
      host.style.setProperty(
        "--vt-drift",
        (11 * Math.sin(scroller.scrollTop / 420)).toFixed(1) + "px"
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(drift);
    };

    let lastKey = "";
    const paint = () => {
      if (sectionKey === "inorganic") return;
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || window.innerHeight;
      if (!w || !h) return;
      const key = `${ohTheme}/${w}/${h}`;
      if (lastKey === key) return;
      const raw = sceneSVG(ohTheme, w, h, { reduced: false, reveal: false });
      if (!raw) {
        host.replaceChildren();
        return;
      }
      const xml = new DOMParser().parseFromString(
        raw.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '),
        "image/svg+xml"
      );
      if (xml.documentElement.localName !== "svg") return;
      const svgEl = document.importNode(xml.documentElement, true) as unknown as SVGSVGElement;

      if (sectionKey === "physical") {
        const durations = [10, 13, 16, 11.5, 14.5, 17.5];
        const svgNs = "http://www.w3.org/2000/svg";
        const candidates = Array.from(svgEl.querySelectorAll("g[transform]"));
        let idx = 0;
        for (const outer of candidates) {
          const tf = outer.getAttribute("transform") || "";
          if (!/^rotate\((32|92|152)\)$/.test(tf)) continue;
          if (outer.querySelector("ellipse")) continue;
          const inner = Array.from(outer.children).find(
            (child): child is SVGGElement =>
              child.tagName.toLowerCase() === "g" &&
              Boolean(child.querySelector('circle[r="5.2"]'))
          );
          if (!inner) continue;
          inner.removeAttribute("transform");
          for (const old of Array.from(inner.getElementsByTagNameNS(svgNs, "animateMotion"))) {
            old.remove();
          }
          const motion = document.createElementNS(svgNs, "animateMotion");
          motion.setAttribute("dur", `${durations[idx % durations.length]}s`);
          motion.setAttribute("begin", `-${((idx * 3.7) % 13).toFixed(1)}s`);
          motion.setAttribute("path", "M52 0 A52 17 0 1 1 -52 0 A52 17 0 1 1 52 0");
          motion.setAttribute("repeatCount", "indefinite");
          if (idx % 2 === 1) {
            motion.setAttribute("keyPoints", "1;0");
            motion.setAttribute("keyTimes", "0;1");
            motion.setAttribute("calcMode", "linear");
          }
          inner.appendChild(motion);
          idx += 1;
        }
      }

      host.replaceChildren(svgEl);
      svgEl.unpauseAnimations?.();
      lastKey = key;
      schedule();
    };

    if (sectionKey !== "inorganic") paint();
    const ro =
      sectionKey !== "inorganic" && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(paint)
        : null;
    ro?.observe(host);
    if (sectionKey !== "inorganic") window.addEventListener("resize", paint, { passive: true });
    if (scroller) scroller.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", paint);
      scroller?.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
      host.style.removeProperty("--vt-drift");
    };
  }, [sectionKey, ohTheme]);

  if (sectionKey !== "inorganic") {
    return (
      <div
        ref={sceneHostRef}
        className="vt-land vt-land-scene"
        data-oh-theme={ohTheme}
        aria-hidden="true"
      />
    );
  }

  return (
    <div ref={sceneHostRef} className="vt-land" aria-hidden="true">
      <svg viewBox="0 0 320 630" focusable="false">
        <defs>
          <path
            id={starId}
            d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
            fill="currentColor"
          />
          <g id={facetId}>
            <path fill="#79d8bb" d="M0 0L-31 -103 -8 -157 23 -120 35 -17Z" />
            <path fill="#c6f4cf" d="M0 0L-31 -103 -10 -95Z" />
            <path fill="#f3fff0" d="M-31 -103L-8 -157 -10 -95Z" />
            <path fill="#abebce" d="M-10 -95L-8 -157 23 -120Z" />
            <path fill="#53c5a7" d="M-10 -95L23 -120 35 -17Z" />
          </g>
        </defs>
        <path fill="#cdf2d9" d="M0 0Q99 61 108 171T177 374T200 550L311 630H0Z" />
        <path fill="#b9ecd0" d="M0 177Q81 255 58 376T123 630H0Z" />
        <use href={`#${facetId}`} transform="translate(48 615) rotate(-13) scale(1.7)" />
        <use href={`#${facetId}`} transform="translate(48 635) rotate(24) scale(1.25)" />
        <use href={`#${facetId}`} transform="translate(117 660) rotate(42) scale(.83)" />
        <use href={`#${facetId}`} transform="translate(9 674) rotate(8) scale(1.15)" />
        <path fill="#93dfba" d="M0 599L54 568 90 603 159 585 210 618 320 630H0Z" />
        <path fill="#6acdad" d="M0 578L79 624 144 611 239 630H0Z" />
        <path fill="#d2ec84" d="M104 605L124 559 147 552 138 584Z" />
        <path fill="#f3ffdc" d="M104 605L124 559 147 552 126 570Z" />
        <path
          fill="#85d4b0"
          d="M35 236l20 12 3 26-21-19zM156 337l-6-16 20-30-1 23z"
        />
        <g color="#fff">
          <use className="glint" style={{ animationDelay: "-1.5s" }} href={`#${starId}`} x="83" y="350" />
          <use className="glint" style={{ animationDelay: "-3.1s" }} href={`#${starId}`} x="186" y="509" />
          <use className="glint" style={{ animationDelay: "-0.8s" }} href={`#${starId}`} transform="translate(33 82) scale(1.5)" />
          <use className="glint" style={{ animationDelay: "-4.4s" }} href={`#${starId}`} x="127" y="184" />
        </g>
      </svg>
      <svg viewBox="0 0 320 630" focusable="false">
        <path fill="#cdf2d9" d="M0 0Q99 61 108 171T177 374T200 550L311 630H0Z" />
        <path fill="#b9ecd0" d="M0 177Q81 255 58 376T123 630H0Z" />
        <use href={`#${facetId}`} transform="translate(48 615) rotate(-13) scale(1.7)" />
        <use href={`#${facetId}`} transform="translate(48 635) rotate(24) scale(1.25)" />
        <use href={`#${facetId}`} transform="translate(117 660) rotate(42) scale(.83)" />
        <use href={`#${facetId}`} transform="translate(9 674) rotate(8) scale(1.15)" />
        <path fill="#93dfba" d="M0 599L54 568 90 603 159 585 210 618 320 630H0Z" />
        <path fill="#6acdad" d="M0 578L79 624 144 611 239 630H0Z" />
        <g color="#fff">
          <use className="glint" style={{ animationDelay: "-2.2s" }} href={`#${starId}`} x="83" y="350" />
          <use className="glint" style={{ animationDelay: "-3.9s" }} href={`#${starId}`} x="186" y="509" />
          <use className="glint" style={{ animationDelay: "-1.1s" }} href={`#${starId}`} transform="translate(33 82) scale(1.5)" />
        </g>
      </svg>
    </div>
  );
}

/**
 * Approved lilac AI chat bubble icon from reference/source/app.
 */
export function VtAiBubbleIcon({ size = 25 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M16 3C8 3 2 8 2 15c0 3 1 6 4 8l-1 6 7-3C23 28 30 22 30 15S24 3 16 3Z"
        fill="currentColor"
      />
      <path
        fill="#ffffff"
        d="M15 7Q16 14 23 15Q16 16 15 23Q14 16 7 15Q14 14 15 7M23 6Q23 9 26 10Q23 10 23 13Q22 10 19 10Q22 9 23 6"
      />
    </svg>
  );
}

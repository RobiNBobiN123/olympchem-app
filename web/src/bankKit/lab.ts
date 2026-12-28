import labCss from "./lab.css?inline";

export type LabVisual =
  | "conical"
  | "round"
  | "bottle"
  | "volumetric"
  | "test"
  | "calculation"
  | "chain"
  | "parts";

export type LabMode = "olympiad" | "quick";

export interface LabGroup {
  key: string;
  label: string;
  title?: string;
  visual: LabVisual;
  done?: number;
  total?: number;
}

export interface LabRenderInput {
  mode: LabMode;
  groups: LabGroup[];
  selected?: string | null;
  dark?: boolean;
}

export interface LabRenderOutput {
  rest: LabGroup[];
  wall: string;
  wash: string;
}

export interface MountedLab {
  render(input: LabRenderInput): LabRenderOutput;
  destroy(): void;
}

// [liquid, dark, foam, edge, tint, accent, cast]
const LIGHT_COLORS = [
  ["#34aff5", "#1387de", "#8ddcff", "#436796", "#e5f4ff", "#195e96", "#cee8ff"],
  ["#9770ed", "#7850d4", "#c9abff", "#655096", "#f0eafe", "#573998", "#e4d7ff"],
  ["#27c4a4", "#0ea88a", "#85f1d7", "#3e777a", "#e1f8f2", "#0c6a5a", "#c8eee8"],
  ["#ff826e", "#ea5d58", "#ffb9a2", "#935568", "#fff0e9", "#a34141", "#ffded2"],
] as const;

const DARK_COLORS = [
  ["#38bdf8", "#0284c7", "#7dd3fc", "#60a5fa", "#112238", "#7dd3fc", "#183354"],
  ["#a78bfa", "#7c3aed", "#ddd6fe", "#9484cf", "#1d1836", "#c4b5fd", "#2d2552"],
  ["#2dd4bf", "#0d9488", "#99f6e4", "#5eb5aa", "#102826", "#5eead4", "#173d3a"],
  ["#fb7185", "#e11d48", "#fecdd3", "#d47c8e", "#2d161f", "#fda4af", "#45202e"],
] as const;

function glassStyle(id: number, dark: boolean): string {
  const palette = dark ? DARK_COLORS[id % 4] : LIGHT_COLORS[id % 4];
  const keys = ["liquid", "dark", "foam", "edge", "tint", "accent", "cast"];
  const extra = dark
    ? `;--label-accent:${palette[5]};--tick-bg:${palette[1]}`
    : `;--label-accent:${palette[5]};--tick-bg:${palette[5]}`;
  return palette.map((s, i) => `--${keys[i]}:${s}`).join(";") + extra;
}

const glassForms = [
  {
    body: "M39 18V38Q39 41 37 44L12 87C7 96 12 102 21 102H79C88 102 93 96 88 87L63 44Q61 41 61 38V18Z",
    fill: "M43 20V39Q43 43 41 46L16 89Q11 98 21 98H79Q89 98 84 89L59 46Q57 43 57 39V20Z",
    bevel: "M54 19V39Q54 44 57 49L79 89Q82 96 77 98H90V19Z",
    shine: "M45 24V38M39 49L23 77M20 83L19 85",
    extra:
      '<path d="M66 54H60M72 65H62M78 76H72" stroke="var(--edge)" opacity=".8" stroke-width="2.9"/>',
    lip: [33, 10, 34, 11],
    shadow: 36,
    top: 39,
    base: 98,
  },
  {
    body: "M39 17V34C24 39 15 51 15 68C15 87 30 102 50 102S85 87 85 68C85 51 76 39 61 34V17Z",
    fill: "M43 19V37C28 42 19 53 19 68C19 85 32 98 50 98S81 85 81 68C81 53 72 42 57 37V19Z",
    bevel: "M54 18V37C83 51 82 90 44 101L100 105V12Z",
    shine: "M45 24V33M38 44Q26 50 24 63M24 70L24.5 72",
    extra: "",
    lip: [33, 9, 34, 11],
    shadow: 24,
    top: 36,
    base: 98,
  },
  {
    body: "M33 31V36C33 41 17 42 17 53V91Q17 102 28 102H72Q83 102 83 91V53C83 42 67 41 67 36V31Z",
    fill: "M37 33V37C37 44 21 45 21 54V90Q21 98 29 98H71Q79 98 79 90V54C79 45 63 44 63 37V33Z",
    bevel: "M60 28V37C60 45 72 46 72 54V90Q72 98 61 101H90V29Z",
    shine: "M34 46Q26 49 26 56V73M26 81V84",
    extra:
      '<path d="M36 17L38 30H62L64 17" fill="var(--cast)" stroke="var(--edge)" stroke-width="3"/><rect x="28" y="12" rx="4" width="44" height="14" fill="var(--liquid)" stroke="var(--edge)" stroke-width="3.6"/><path d="M35 17H47" stroke="white" opacity=".8" stroke-width="3"/>',
    lip: [28, 26, 44, 9],
    shadow: 31,
    top: 45,
    base: 98,
  },
  {
    body: "M41 14V40C41 57 19 67 19 86C19 97 26 102 37 102H63C74 102 81 97 81 86C81 67 59 57 59 40V14Z",
    fill: "M45 15V40C45 57 23 69 23 86Q23 98 37 98H63Q77 98 77 86C77 69 55 57 55 40V15Z",
    bevel: "M53 12V39C53 61 88 90 57 102H93V12Z",
    shine: "M47 22V42M42 57C38 64 29 73 28 82M28 88L29 90",
    extra: '<path d="M41 33H59" stroke="var(--dark)" stroke-width="3.6"/>',
    lip: [35, 5, 30, 11],
    shadow: 26,
    top: 33,
    base: 98,
  },
  {
    body: "M31 17V81A19 19 0 0 0 69 81V17Z",
    fill: "M35 18V81A15 15 0 0 0 65 81V18Z",
    bevel: "M60 13V82Q60 94 49 99H73V13Z",
    shine: "M37 23V32M37 56V77",
    extra: "",
    lip: [26, 10, 48, 11],
    shadow: 17,
    top: 24,
    base: 96,
  },
] as const;

const marks = [
  '<path d="M41 43L47 49L59 36"/>',
  '<path d="M42 39H58M50 32V46M42 52H58"/>',
  '<path d="M39 43H60M54 37L60 43L54 49"/><circle cx="41" cy="43" r="2" fill="white"/>',
  '<path d="M47 36H58M47 43H58M47 50H58M41 36H41.1M41 43H41.1M41 50H41.1"/>',
] as const;

function iconForm(id: number, uid: string): string {
  const tube = id >= 4;
  const form = glassForms[Math.min(4, id)];
  const [x, y, w, h] = form.lip;
  const lip = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4.3" fill="var(--cast)"/>
 <rect x="${x + 1}" y="${y + 1}" width="${w - 9}" height="${h - 3}" rx="3.4" fill="var(--ohb-glass-hi, white)"/>
 <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4.3" fill="none" stroke="var(--edge)" stroke-width="3.6"/>`;
  return `<svg class="apparatus" viewBox="0 0 100 112" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
 <defs>
 <clipPath id="inside${uid}"><path d="${form.fill}"/></clipPath>
 <clipPath id="shell${uid}"><path d="${form.body}"/></clipPath>
 <clipPath id="wet${uid}"><path class="fluid"/></clipPath>
 </defs>
 <g class="handle">
 <path d="${form.body}" fill="var(--ohb-glass-bg, #fdfdff)" fill-opacity=".92"/>
 <path d="${form.fill}" fill="var(--cast)" opacity=".55"/>
 <g clip-path="url(#inside${uid})">
 <g clip-path="url(#wet${uid})" class="liquidGroup">
 <rect width="100" height="103" fill="var(--liquid)"/>
 <path d="${form.fill}" stroke="var(--dark)" opacity=".67" stroke-width="10"/>
 <path class="meniscus" stroke="var(--foam)" stroke-width="6.8"/>
 <g class="air" fill="white" opacity=".8"><circle r="2.7"/><circle r="1.7"/><circle r="2.1"/></g>
 </g></g>
 <path clip-path="url(#shell${uid})" d="${form.bevel}" fill="var(--edge)" opacity=".13"/>
 <path d="${form.body}" stroke-width="3.8" stroke="var(--edge)"/>
 <path d="${form.shine}" stroke="var(--ohb-glass-shine, white)" stroke-width="4.8" opacity=".95"/>
 ${form.extra}${lip}
 ${
   tube
     ? `<path d="M33 29H67V55H33Z" fill="var(--dark)"/><g stroke="white" stroke-width="3.7">${marks[id - 4]}</g>`
     : ""
 }
 </g></svg>`;
}

let serial = 0;

export const visuals: readonly LabVisual[] = Object.freeze([
  "conical",
  "round",
  "bottle",
  "volumetric",
  "test",
  "calculation",
  "chain",
  "parts",
]);

export function progress(g: { done?: number; total?: number }) {
  const { done, total } = g;
  if (
    typeof done !== "number" ||
    typeof total !== "number" ||
    !Number.isSafeInteger(done) ||
    !Number.isSafeInteger(total) ||
    done < 0 ||
    total < 0 ||
    done > total
  ) {
    return null;
  }
  return { done, total, level: total === 0 ? 0 : done / total, complete: total > 0 && done === total };
}

export function partition(mode: LabMode, groups: LabGroup[]) {
  const keys = new Set<string>();
  const used = new Set<number>();
  const slots: { kind: number; g: LabGroup }[] = [];
  const rest: LabGroup[] = [];
  for (const g of groups) {
    if (!g?.key?.trim() || keys.has(g.key)) continue;
    keys.add(g.key);
    const kind = visuals.indexOf(g.visual);
    if (
      kind < 0 ||
      (kind >= 4) !== (mode === "quick") ||
      used.has(kind) ||
      typeof g.label !== "string" ||
      !g.label.trim()
    ) {
      rest.push(g);
      continue;
    }
    used.add(kind);
    slots.push({ kind, g });
  }
  return { slots, rest };
}

interface WaterState {
  level: number;
  frame: number;
  liquid: SVGPathElement;
  surface: SVGPathElement;
  air: SVGCircleElement[];
}

export function mountLab(
  container: HTMLElement,
  {
    onSelect,
    onMode,
    cssText,
    nonce,
  }: {
    onSelect: (key: string, wasSelected: boolean) => void;
    onMode?: (mode: LabMode) => void;
    cssText?: string;
    nonce?: string;
  }
): MountedLab {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  const css = document.createElement("style");
  if (nonce) css.nonce = nonce;
  css.textContent = cssText ?? labCss;

  const stage = document.createElement("div");
  stage.className = "lab";
  stage.setAttribute("role", "group");

  const uid = "ohLab" + ++serial + "_";
  const checkIcon =
    '<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l4 4L19 6"/></svg>';
  const $ = <T extends Element>(q: string) => stage.querySelector<T>(q);

  let mode: 0 | 1 | null = null;
  let dead = false;
  let isDark = false;
  const links = new WeakMap<HTMLButtonElement, string>();
  const levels = new Map<number, number>();
  const waterMap = new WeakMap<SVGSVGElement, WaterState>();
  const tally = (id: number) => ({ level: levels.get(id) ?? 0 });
  const chooseMode = (n: 0 | 1) => onMode?.(n ? "quick" : "olympiad");

  function benchSlot(i: number): string {
    const tube = i >= 4;
    const f = glassForms[Math.min(4, i)];
    return `<button type="button" class="sample${tube ? " isTube" : ""}" data-s="${i}" style="${glassStyle(i, false)}">
 <span class="space">
 <svg class="contact" viewBox="0 0 100 112" aria-hidden="true">
 <ellipse cx="50" cy="102" rx="${f.shadow + 5}" ry="5.1" fill="var(--edge)" opacity=".16"/>
 <ellipse cx="50" cy="102" rx="${f.shadow - 2}" ry="3" fill="var(--edge)" opacity=".14"/>
 </svg>
 ${tube ? '<span class="hole"></span>' : ""}
 ${iconForm(i, uid + i)}
 <span class="chosenTick">${checkIcon}</span>
 </span>
 <span class="caption"><span class="sampleName"></span><span class="count"></span></span></button>`;
  }

  for (const n of [0, 1] as const) {
    const tray = document.createElement("div");
    tray.className = n ? "tray rack" : "tray";
    tray.dataset.mode = String(n);
    tray.inert = true;
    tray.setAttribute("aria-hidden", "true");
    if (n) {
      tray.innerHTML =
        '<div class="stand" aria-hidden="true"><i></i><b></b><em></em><span></span></div>';
    }
    for (let i = 4 * n; i < 4 * n + 4; i++) {
      tray.insertAdjacentHTML("beforeend", benchSlot(i));
    }
    if (n) {
      tray.insertAdjacentHTML("beforeend", '<div class="rail" aria-hidden="true"></div>');
    }
    stage.append(tray);
  }
  root.append(css, stage);
  container.replaceChildren(host);
  const buttons = Array.from(stage.querySelectorAll<HTMLButtonElement>("button.sample"));

  const motionPref = window.matchMedia("(prefers-reduced-motion: reduce)");
  const canMove = () => !motionPref.matches && typeof Element.prototype.animate === "function";
  const motionCurve = "cubic-bezier(.19,.83,.25,1)";
  const overshoot = "cubic-bezier(.2,.82,.22,1.14)";
  const snap = (
    e: Element | null,
    k: Keyframe[],
    d: number,
    delay = 0,
    curve = motionCurve
  ) => {
    if (canMove() && e) e.animate(k, { duration: d, delay, easing: curve, fill: "backwards" });
  };
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

  function flow(glass: SVGSVGElement, id: number, ratio: number, action = "", delay = 0) {
    let w = waterMap.get(glass);
    const tube = id >= 4;
    const form = glassForms[Math.min(4, id)];
    if (!w) {
      w = {
        level: ratio,
        frame: 0,
        liquid: glass.querySelector<SVGPathElement>(".fluid")!,
        surface: glass.querySelector<SVGPathElement>(".meniscus")!,
        air: Array.from(glass.querySelectorAll<SVGCircleElement>(".air circle")),
      };
      waterMap.set(glass, w);
    }
    cancelAnimationFrame(w.frame);
    const init = w.level;
    const inc = ratio > init;
    const full = ratio === 1;
    const start = performance.now() + delay;
    const rise = action === "raise";
    const splash = action === "gain";
    const dur = splash ? 1100 : action === "nudge" ? 640 : 830;
    const sign = action === "left" ? 1 : action === "right" ? -1 : id % 2 ? -1 : 1;
    const amp = (splash ? 3 : rise ? 5 : action === "nudge" ? 2 : 3.75) * (tube ? 0.71 : 1);
    const d = id % 4;
    const state = w;

    function paint(now: number) {
      if (!glass.isConnected) return;
      const elapsed = now - start;
      const t = action && canMove() ? clamp01(elapsed / dur) : 1;
      const prog = inc ? clamp01(t * 1.52) : clamp01(t * 1.85);
      state.level = init + (ratio - init) * prog * prog * (3 - 2 * prog);
      const level = state.level;
      const depth = level === 0 ? 0 : Math.pow(level, tube ? 0.91 : [0.89, 1, 0.96, 0.89][d]);
      const y = level === 0 ? 103 : form.base - (form.base - form.top) * depth;
      const energy = Math.pow(1 - t, 1.9);
      const tip = sign * amp * Math.sin(t * 5.1 * Math.PI) * energy;
      const wave = (tube ? 1.1 : 1.75) + Math.sin(t * 6 * Math.PI) * amp * energy * 0.68;
      const width = tube ? 15 : [30, 31, 29, 25][d];
      const phase = sign * wave * (tube ? 1.6 : 2);
      const xy = (x: number, v: number) => `${(50 + x).toFixed(2)} ${(y + v + (tip * x) / width).toFixed(2)}`;
      const line = `M${xy(-50, 0)} L${xy(-width, 0)} C${xy(-width * 0.23, -phase)} ${xy(width * 0.24, phase)} ${xy(width, 0)} L${xy(50, 0)}`;
      state.liquid.setAttribute("d", line + " V108H0Z");
      state.surface.setAttribute("d", line);
      state.air.forEach((b, i) => {
        const p = clamp01((t - i * 0.127 - 0.045) / 0.67);
        let h = 0;
        if (p > 0 && p < 1 && level > 0) h = Math.sin(p * Math.PI) * (splash && full ? 1.29 : 0.96);
        const x = 50 + (i === 0 ? -8 : i === 1 ? 10 : 2) * (tube ? 0.68 : 1) + Math.sin(p * 6 + i) * 1.6;
        b.setAttribute("transform", `translate(${x} ${95 - (95 - y + 2) * p}) scale(${h})`);
      });
      if (t < 1) state.frame = requestAnimationFrame(paint);
      else state.frame = 0;
    }
    paint(performance.now());
  }

  function kick(button: HTMLButtonElement, action: string, delay = 0) {
    const svg = button.querySelector<SVGSVGElement>(".apparatus");
    const body = svg?.querySelector<SVGGElement>(".handle");
    if (!svg || !body) return;
    const id = Number(button.dataset.s);
    flow(svg, id, tally(id).level, action, delay);
    if (!canMove()) return;
    body.getAnimations().forEach((x) => x.cancel());
    const direction = id % 2 ? -1 : 1;
    const angle = (id > 3 ? 2.5 : action === "raise" ? 6 : action === "gain" ? 3.1 : 2.4) * direction;
    snap(
      body,
      [
        { transform: "rotate(0)" },
        { transform: `rotate(${-angle}deg)`, offset: 0.21 },
        { transform: `rotate(${angle * 0.52}deg)`, offset: 0.52 },
        { transform: `rotate(${-angle * 0.15}deg)`, offset: 0.8 },
        { transform: "rotate(0)" },
      ],
      action === "nudge" ? 466 : 578,
      delay,
      "ease-in-out"
    );
  }

  function progressLift(btn: HTMLButtonElement) {
    snap(
      btn.querySelector(".space"),
      [{ transform: "translateY(0)" }, { transform: "translateY(-5px)", offset: 0.33 }, { transform: "translateY(0)" }],
      470,
      0,
      "ease-in-out"
    );
    snap(
      btn.querySelector(".count"),
      [{ transform: "scale(1)" }, { transform: "scale(1.11)", offset: 0.45 }, { transform: "scale(1)" }],
      465,
      170
    );
  }

  function switchBench(first: boolean) {
    if (mode === null) return;
    const next = $<HTMLDivElement>(`.tray[data-mode="${mode}"]`);
    const prev = $<HTMLDivElement>(`.tray[data-mode="${1 - mode}"]`);
    if (!next || !prev) return;
    const dir = mode ? 1 : -1;
    for (const tray of [next, prev]) {
      tray.getAnimations?.({ subtree: true }).forEach((a) => {
        if (a.id === "shift") a.cancel();
      });
      tray.inert = tray === prev;
      tray.setAttribute("aria-hidden", String(tray === prev));
      tray.classList.toggle("inView", tray === next);
    }
    if (!canMove()) return;
    const play = (el: Element | null, keys: Keyframe[], d: number, delay: number, curve = motionCurve) => {
      if (el) el.animate(keys, { id: "shift", duration: d, delay, easing: curve, fill: "backwards" });
    };
    const pull = Number(prev.dataset.pull) || 0;
    delete prev.dataset.pull;
    const wait = first ? 10 : 119;
    if (!first) {
      play(
        prev,
        [
          { opacity: 1, transform: `translateX(${pull}px)`, visibility: "visible" },
          { opacity: 0, transform: `translateX(calc(${pull}px + ${-dir * 7}%)) translateY(3px)`, visibility: "visible" },
        ],
        203,
        0,
        "cubic-bezier(.36,0,.68,.84)"
      );
    }
    play(
      next,
      [{ opacity: 0, transform: `translateX(${first ? 0 : dir * 5}%)` }, { opacity: 1, transform: "translateX(0)" }],
      335,
      wait
    );
    if (mode) {
      next.querySelectorAll(".stand,.rail,.hole").forEach((el) => {
        play(el, [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "translateY(0)" }], 306, wait, overshoot);
      });
    }
    next.querySelectorAll<HTMLButtonElement>(".sample:not([hidden])").forEach((el, i) => {
      const stagger = wait + (mode ? 70 : 5) + (mode || first ? i : 3 - i) * 36;
      const glass = el.querySelector<SVGSVGElement>(".apparatus");
      if (!glass) return;
      const drop = mode ? 23 : 12;
      play(
        glass,
        [
          { opacity: 0, translate: `0 -${drop}px` },
          { opacity: 1, translate: "0 1px", offset: 0.61 },
          { opacity: 1, translate: "0 -1.6px", offset: 0.8 },
          { opacity: 1, translate: "0 0" },
        ],
        mode ? 426 : 375,
        stagger,
        "cubic-bezier(.28,.28,.22,1)"
      );
      play(el.querySelector(".contact"), [{ opacity: 0 }, { opacity: 1 }], 300, stagger);
      play(
        el.querySelector(".caption"),
        [{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }],
        235,
        wait + (mode || first ? i : 3 - i) * 25
      );
      const id = Number(el.dataset.s);
      const p = tally(id);
      if (first) flow(glass, id, 0);
      flow(glass, id, p.level, first ? "gain" : "land", stagger + 74);
    });
  }

  function render({ mode: channel, groups, selected = null, dark = false }: LabRenderInput): LabRenderOutput {
    if (dead) return { rest: [], wall: "#efeeff", wash: "#7965bd" };
    const { slots, rest } = partition(channel, groups);
    const first = mode === null;
    const old = mode;
    const themeChanged = isDark !== dark;
    isDark = dark;
    mode = channel === "quick" ? 1 : 0;
    const tray = $<HTMLDivElement>(`.tray[data-mode="${mode}"]`);
    const changing = mode !== old;
    const on = slots.find((v) => v.g.key === selected);
    const palette = on ? (dark ? DARK_COLORS[on.kind % 4] : LIGHT_COLORS[on.kind % 4]) : null;
    const wall = palette?.[4] ?? (dark ? (mode ? "#111c2d" : "#15182c") : mode ? "#eaf1ff" : "#efeeff");
    const wash = palette?.[3] ?? (dark ? (mode ? "#5b79b5" : "#8070c2") : mode ? "#647cc2" : "#7965bd");
    host.style.setProperty("--wall", wall);
    host.style.setProperty("--wash", wash);
    host.hidden = !slots.length;
    stage.setAttribute("aria-label", mode ? "Форматы задач" : "Олимпиады");
    if (tray) {
      tray.style.gridTemplateColumns = `repeat(${Math.max(1, slots.length)}, minmax(0, 1fr))`;
    }

    for (let id = 4 * mode; id < 4 * mode + 4; id++) {
      const el = buttons[id];
      const index = slots.findIndex((v) => v.kind === id);
      if (index === -1) {
        el.hidden = true;
        links.delete(el);
        levels.delete(id);
        continue;
      }
      if (themeChanged || first) {
        el.setAttribute("style", `${glassStyle(id, dark)};order:${index}`);
      } else {
        el.style.order = String(index);
      }
      const g = slots[index].g;
      const oldKey = links.get(el);
      const active = selected === g.key;
      const prev = levels.get(id);
      const p = progress(g);
      const was = el.classList.contains("chosen");
      const wasKnown = el.dataset.known === "yes";
      const level = p?.level ?? 0;
      el.hidden = false;
      links.set(el, g.key);
      levels.set(id, level);
      el.dataset.known = p ? "yes" : "no";
      const nameEl = el.querySelector<HTMLElement>(".sampleName");
      if (nameEl) nameEl.textContent = g.label;
      el.title = g.title || g.label;
      const count = el.querySelector<HTMLElement>(".count");
      if (count) {
        count.replaceChildren();
        if (p?.complete) count.insertAdjacentHTML("afterbegin", checkIcon);
        if (p) count.append(p.total ? `${p.done} из ${p.total}` : "Нет задач");
      }
      el.setAttribute(
        "aria-label",
        el.title +
          (p ? (p.total ? `. Решено ${p.done} из ${p.total}` : ". Нет задач") : ". Загрузка статистики")
      );
      el.setAttribute("aria-pressed", String(active));
      el.classList.toggle("chosen", active);
      el.classList.toggle("full", Boolean(p?.complete));
      const svg = el.querySelector<SVGSVGElement>(".apparatus");
      if (svg) {
        if (changing || oldKey !== g.key || !p || !wasKnown) flow(svg, id, level);
        else if (prev !== level) {
          kick(el, "gain");
          if (level > (prev ?? 0)) progressLift(el);
        } else if (active !== was) {
          kick(el, active ? "raise" : "lower");
        }
      }
    }
    if (changing) switchBench(first);
    return { rest, wall, wash };
  }

  // Re-paint style tokens for the inactive tray on theme switch
  const syncInactiveTheme = () => {
    for (let i = 0; i < 8; i++) {
      const el = buttons[i];
      const ord = el.style.order;
      el.setAttribute("style", `${glassStyle(i, isDark)}${ord ? `;order:${ord}` : ""}`);
    }
  };

  stage.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button.sample");
    if (!dead && b && !b.hidden && !b.closest<HTMLDivElement>(".tray")?.inert && links.has(b)) {
      const key = links.get(b)!;
      onSelect(key, b.getAttribute("aria-pressed") === "true");
    }
  });

  if (onMode) {
    let start: { x: number; y: number; id: number; tray: HTMLDivElement; px: number; moved: boolean } | null = null;
    let suppress = 0;
    const cancel = (v: typeof start) => {
      if (!v || !v.moved) return;
      const tray = v.tray;
      tray.style.removeProperty("translate");
      if (canMove()) {
        tray.animate([{ translate: `${v.px}px 0` }, { translate: "0px 0" }], {
          id: "spring",
          duration: 310,
          easing: overshoot,
        });
      }
    };
    stage.addEventListener("pointerover", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLButtonElement>(".sample");
      if (!el || start || e.pointerType !== "mouse" || el.contains(e.relatedTarget as Node) || !canMove()) return;
      if (el.closest<HTMLDivElement>(".tray")?.inert) return;
      const svg = el.querySelector<SVGSVGElement>(".apparatus");
      if (svg?.getAnimations().some((a) => a.id === "shift")) return;
      kick(el, "nudge");
    });
    stage.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      const tray = $<HTMLDivElement>(".inView");
      if (!tray) return;
      tray.getAnimations?.().forEach((a) => {
        if (a.id === "spring") a.cancel();
      });
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, tray, px: 0, moved: false };
      suppress = 0;
    });
    stage.addEventListener("pointermove", (e) => {
      if (!start || start.id !== e.pointerId) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!start.moved) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
          start = null;
          return;
        }
        if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        start.moved = true;
        stage.setPointerCapture?.(e.pointerId);
        if (canMove()) {
          start.tray.querySelectorAll<HTMLButtonElement>(".sample:not([hidden])").forEach((el) => {
            const id = Number(el.dataset.s);
            const svg = el.querySelector<SVGSVGElement>(".apparatus");
            if (svg) flow(svg, id, tally(id).level, dx > 0 ? "right" : "left");
          });
        }
      }
      if (!canMove()) return;
      const moves = dx < 0 ? mode === 0 : mode === 1;
      const reach = moves ? 38 : 14;
      start.px = Math.sign(dx) * reach * (1 - Math.exp(-Math.abs(dx) / (moves ? 89 : 65)));
      start.tray.style.translate = `${start.px}px 0`;
    });
    stage.addEventListener("pointercancel", () => {
      cancel(start);
      start = null;
    });
    stage.addEventListener("pointerleave", (e) => {
      if (start && !stage.hasPointerCapture?.(e.pointerId)) {
        cancel(start);
        start = null;
      }
    });
    stage.addEventListener("pointerup", (e) => {
      if (!start || start.id !== e.pointerId) return;
      const v = start;
      const dx = e.clientX - v.x;
      const dy = e.clientY - v.y;
      start = null;
      if (v.moved) suppress = performance.now() + 240;
      const target: 0 | 1 = dx < 0 ? 1 : 0;
      if (Math.abs(dx) > 43 && Math.abs(dx) > Math.abs(dy) * 1.4 && target !== mode) {
        suppress = performance.now() + 240;
        v.tray.style.removeProperty("translate");
        v.tray.dataset.pull = String(v.px);
        chooseMode(target);
      } else {
        cancel(v);
      }
    });
    stage.addEventListener(
      "click",
      (e) => {
        if (e.detail && suppress > performance.now()) {
          e.preventDefault();
          e.stopPropagation();
          suppress = 0;
        }
      },
      true
    );
  }

  return {
    render(input) {
      const prevDark = isDark;
      const out = render(input);
      if (prevDark !== Boolean(input.dark)) syncInactiveTheme();
      return out;
    },
    destroy() {
      dead = true;
      for (const el of stage.querySelectorAll<SVGSVGElement>(".apparatus")) {
        cancelAnimationFrame(waterMap.get(el)?.frame ?? 0);
      }
      stage.getAnimations?.({ subtree: true }).forEach((a) => a.cancel());
      host.remove();
    },
  };
}

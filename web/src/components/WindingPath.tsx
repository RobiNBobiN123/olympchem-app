import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LocateFixed, Lock, Play, Star } from "lucide-react";
import {
  connectors,
  formatDecimalComma,
  NodeCenter,
  pluralizeSteps,
  pluralizeTasks,
  rowHeight,
  sectionIdToOhTheme,
} from "../pathKit/path";
import { AttachedScene, attachScene } from "../pathKit/scene";
import { AllowedGrade, GradeLevel, Lesson, SectionId } from "../types";

interface WindingPathProps {
  trackId: string;
  sectionId: SectionId;
  lessons: Lesson[];
  completedSteps: Record<string, number[]>;
  gradeFilter: GradeLevel;
  hasGradeFilter: boolean;
  isGradeRestricted: boolean;
  allowedGrades: AllowedGrade[];
  onSelectLesson: (lesson: Lesson) => void;
  onSwipeNext: () => void;
  onSwipePrev: () => void;
  onScrollStart?: () => void;
  locateSignal: number;
  loadingLessonId?: string | null;
}

function WaveLiquid({ pct }: { pct: number }) {
  if (pct <= 0) return <span className="oh-fluid" aria-hidden="true" />;
  const y = 100 - pct;
  return (
    <span className="oh-fluid" aria-hidden="true">
      <span className="oh-surface">
        <span className="oh-wave">
          <svg viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
            <path
              fill="var(--liquid)"
              d={`M0 ${y}q25-7 50 0t50 0t50 0t50 0V104H0Z`}
            />
            <path
              fill="var(--accent)"
              d={`M0 ${y + 5}q25 6 50 0t50 0t50 0t50 0V104H0Z`}
            />
            <g transform="translate(0 0)" fill="white" opacity=".55">
              <circle cx="25" cy="73" r="3.1" />
              <circle cx="32" cy="81" r="1.9" />
              <circle cx="78" cy="65" r="2.4" />
            </g>
            <g transform="translate(100 0)" fill="white" opacity=".55">
              <circle cx="25" cy="73" r="3.1" />
              <circle cx="32" cy="81" r="1.9" />
              <circle cx="78" cy="65" r="2.4" />
            </g>
          </svg>
        </span>
      </span>
    </span>
  );
}

export function WindingPath({
  trackId,
  sectionId,
  lessons,
  completedSteps,
  gradeFilter,
  hasGradeFilter,
  isGradeRestricted,
  allowedGrades,
  onSelectLesson,
  onSwipeNext,
  onSwipePrev,
  onScrollStart,
  locateSignal,
  loadingLessonId = null,
}: WindingPathProps) {
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const attachedSceneRef = useRef<AttachedScene | null>(null);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const routeRef = useRef<HTMLDivElement | null>(null);
  const linksRef = useRef<SVGSVGElement | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onScrollStartRef = useRef(onScrollStart);
  onScrollStartRef.current = onScrollStart;

  const swayState = useRef({ lastY: 0, tilt: 0, rate: 0, frame: 0 });
  const isLocatingRef = useRef(false);
  const locateTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const mountedFilterRef = useRef<string>(`${trackId}:${sectionId}:${gradeFilter}`);
  const prevLocateSignalRef = useRef(locateSignal);

  const [showReturn, setShowReturn] = useState(false);
  const [tapLessonId, setTapLessonId] = useState<string | null>(null);

  const items = useMemo(() => {
    return lessons.map((lesson) => {
      const totalSteps = Math.max(1, lesson.steps.length || lesson.stepCount || 1);
      const doneArr = completedSteps[lesson.id] ?? [];
      const stepsDone = Math.min(totalSteps, new Set(doneArr).size);
      const pct = Math.round((stepsDone / totalSteps) * 100);
      return { lesson, stepsDone, totalSteps, pct };
    });
  }, [lessons, completedSteps]);

  const focusIdx = useMemo(() => {
    if (items.length === 0) return -1;
    const partial = items.findIndex((x) => x.pct > 0 && x.pct < 100);
    if (partial !== -1) return partial;
    const firstTodo = items.findIndex((x) => x.pct === 0);
    if (firstTodo !== -1) return firstTodo;
    return items.length - 1;
  }, [items]);

  const focusLessonId = focusIdx >= 0 ? items[focusIdx].lesson.id : null;
  const focusIdxRef = useRef(focusIdx);
  focusIdxRef.current = focusIdx;

  const updateReturnBtn = useCallback(() => {
    const map = mapRef.current;
    const route = routeRef.current;
    if (!map || !route || focusIdxRef.current < 0) {
      setShowReturn(false);
      return;
    }
    const activeEl = route.querySelector<HTMLElement>(".oh-module.is-active");
    if (!activeEl) {
      setShowReturn(false);
      return;
    }
    const mapRect = map.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    const centerY = elRect.top + elRect.height / 2 - mapRect.top;
    const visible = centerY > 14 && centerY < mapRect.height - 14;
    setShowReturn(!visible);
  }, []);

  const drawLayout = useCallback(() => {
    const map = mapRef.current;
    const route = routeRef.current;
    const svg = linksRef.current;
    if (!map || !route || !svg) return;

    const isPhysicalRe = trackId === "vsosh_re" && sectionId === "physical";
    route.style.setProperty("--row", `${rowHeight(map.clientHeight, isPhysicalRe)}px`);

    const w = route.clientWidth;
    const h = route.offsetHeight;
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));

    const buttons = Array.from(route.querySelectorAll<HTMLElement>(".oh-module"));
    if (buttons.length < 2 || w <= 0) {
      svg.innerHTML = "";
      updateReturnBtn();
      return;
    }

    const centers: NodeCenter[] = [];
    for (const btn of buttons) {
      const node = btn.querySelector<HTMLElement>(".oh-node");
      if (!node) continue;
      centers.push({
        x: node.offsetLeft,
        y: btn.offsetTop + node.offsetTop + node.offsetHeight / 2,
        radius: node.offsetHeight / 2,
        rowTop: btn.offsetTop,
        active: btn.classList.contains("is-active"),
      });
    }

    if (centers.length < 2) {
      svg.innerHTML = "";
      updateReturnBtn();
      return;
    }

    try {
      const list = connectors(w, centers);
      svg.innerHTML = list
        .map(
          (c) =>
            `<path d="${c.ribbon}" stroke="var(--pathway)" stroke-width="18" stroke-linecap="round" fill="none"/>` +
            `<path d="${c.guide}" stroke="var(--guide)" stroke-width="3" stroke-dasharray="5 8" stroke-linecap="round" fill="none"/>` +
            `<path d="${c.tip}" transform="${c.tipTransform}" stroke="var(--guideEnd)" stroke-linecap="round" stroke-linejoin="round" stroke-width="3" fill="none"/>`
        )
        .join("");
    } catch {
      svg.innerHTML = "";
    }
    updateReturnBtn();
  }, [trackId, sectionId, updateReturnBtn]);

  const locate = useCallback(
    (smooth: boolean) => {
      const map = mapRef.current;
      const route = routeRef.current;
      if (!map || !route || focusIdxRef.current < 0) return;
      const el = route.querySelector<HTMLElement>(".oh-module.is-active");
      if (!el) return;
      const y =
        focusIdxRef.current < 2 && map.clientHeight > 410
          ? map.scrollHeight
          : route.offsetTop + el.offsetTop + el.offsetHeight / 2 - map.clientHeight * 0.55;
      isLocatingRef.current = true;
      if (locateTimerRef.current !== null) {
        window.clearTimeout(locateTimerRef.current);
      }
      map.scrollTo({
        top: Math.max(0, y),
        behavior: smooth ? "smooth" : "instant",
      });
      swayState.current.lastY = map.scrollTop;
      locateTimerRef.current = window.setTimeout(() => {
        isLocatingRef.current = false;
        locateTimerRef.current = null;
        if (mapRef.current) swayState.current.lastY = mapRef.current.scrollTop;
      }, smooth ? 420 : 120);
      updateReturnBtn();
      requestAnimationFrame(updateReturnBtn);
    },
    [updateReturnBtn]
  );

  // Attach / update full-bleed atmospheric SVG scene
  const ohTheme = sectionIdToOhTheme(sectionId);
  useEffect(() => {
    const host = sceneRef.current;
    const scroller = mapRef.current;
    if (!host || !scroller) return;
    if (!attachedSceneRef.current) {
      attachedSceneRef.current = attachScene(host, scroller, ohTheme);
    } else {
      attachedSceneRef.current.update(ohTheme);
    }
  }, [ohTheme]);

  useEffect(() => {
    return () => {
      attachedSceneRef.current?.destroy();
      attachedSceneRef.current = null;
      if (swayState.current.frame) {
        cancelAnimationFrame(swayState.current.frame);
      }
      if (locateTimerRef.current !== null) {
        window.clearTimeout(locateTimerRef.current);
      }
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
    };
  }, []);

  // Re-measure connectors on layout/content/resize changes
  useEffect(() => {
    const map = mapRef.current;
    const route = routeRef.current;
    if (!map || !route) return;
    drawLayout();
    const roRoute = new ResizeObserver(() => drawLayout());
    const roMap = new ResizeObserver(() => {
      const nearBottom = map.scrollHeight - map.scrollTop - map.clientHeight < 130;
      drawLayout();
      if (nearBottom) map.scrollTop = map.scrollHeight;
    });
    roRoute.observe(route);
    roMap.observe(map);
    return () => {
      roRoute.disconnect();
      roMap.disconnect();
    };
  }, [drawLayout, items.length, focusLessonId]);

  // Initial scroll + font-ready layout alignment (NOT re-run when completedSteps changes!)
  useEffect(() => {
    const key = `${trackId}:${sectionId}:${gradeFilter}`;
    const prevKey = mountedFilterRef.current;
    const isFilterOnlyChange =
      prevKey.startsWith(`${trackId}:${sectionId}:`) && prevKey !== key;
    mountedFilterRef.current = key;

    const raf = requestAnimationFrame(() => {
      drawLayout();
      locate(false);
      if (mapRef.current) swayState.current.lastY = mapRef.current.scrollTop;
    });

    if (isFilterOnlyChange && routeRef.current) {
      routeRef.current.classList.remove("is-refilter");
      void routeRef.current.offsetWidth;
      routeRef.current.classList.add("is-refilter");
      window.setTimeout(() => routeRef.current?.classList.remove("is-refilter"), 245);
    }

    return () => cancelAnimationFrame(raf);
  }, [trackId, sectionId, gradeFilter, drawLayout, locate]);

  useEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => {
      if (!alive) return;
      drawLayout();
      locate(false);
      if (mapRef.current) swayState.current.lastY = mapRef.current.scrollTop;
    });
    return () => {
      alive = false;
    };
  }, [drawLayout, locate]);

  // Re-tapping «Путь» bottom nav scrolls smoothly back to active module
  useEffect(() => {
    if (locateSignal === prevLocateSignalRef.current) return;
    prevLocateSignalRef.current = locateSignal;
    locate(true);
  }, [locateSignal, locate]);

  // Liquid spring-inertia sway on scroll + return button visibility
  useEffect(() => {
    const map = mapRef.current;
    const route = routeRef.current;
    if (!map || !route) return;

    const settle = () => {
      const s = swayState.current;
      s.rate += (0 - s.tilt) * 0.085;
      s.rate *= 0.85;
      s.tilt += s.rate;
      if (Math.abs(s.tilt) + Math.abs(s.rate) < 0.05) {
        s.rate = 0;
        s.tilt = 0;
        s.frame = 0;
        route.style.setProperty("--sway", "0deg");
        return;
      }
      s.frame = requestAnimationFrame(settle);
      const swayDeg = Math.max(-15, Math.min(15, s.tilt * 1.45));
      route.style.setProperty("--sway", `${swayDeg.toFixed(2)}deg`);
    };

    const onScroll = () => {
      onScrollStartRef.current?.();
      updateReturnBtn();
      const s = swayState.current;
      const delta = map.scrollTop - s.lastY;
      s.lastY = map.scrollTop;
      if (isLocatingRef.current || Math.abs(delta) > 420 || delta === 0) return;
      const impulse = Math.max(-80, Math.min(80, delta));
      s.rate = Math.max(-7.5, Math.min(7.5, s.rate + impulse * 0.16));
      if (!s.frame) s.frame = requestAnimationFrame(settle);
    };

    map.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      map.removeEventListener("scroll", onScroll);
    };
  }, [updateReturnBtn]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStart.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStart.current.x;
    const dy = t.clientY - touchStart.current.y;
    touchStart.current = null;
    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) onSwipeNext();
      else onSwipePrev();
    }
  };

  const handleClickModule = (lesson: Lesson) => {
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
    }
    setTapLessonId(lesson.id);
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      setTapLessonId((prev) => (prev === lesson.id ? null : prev));
    }, 520);
    onSelectLesson(lesson);
  };

  return (
    <div
      className="oh-canvas"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div ref={sceneRef} className="oh-scene" aria-hidden="true" />

      <div ref={mapRef} className="oh-map-scroll">
        {isGradeRestricted && (
          <div className="oh-wrap">
            <div className="oh-access-note">
              <Lock size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>Доступны классы: {allowedGrades.join(", ")}</span>
            </div>
          </div>
        )}

        <div ref={routeRef} className="oh-wrap oh-route">
          <svg ref={linksRef} className="oh-links" aria-hidden="true" />

          {items.length === 0 ? (
            <div className="oh-empty">
              {isGradeRestricted
                ? "В этом разделе нет модулей для вашего класса."
                : "Нет модулей для выбранного фильтра."}
            </div>
          ) : (
            items.map(({ lesson, totalSteps, pct }) => {
              const isActive = lesson.id === focusLessonId;
              const isTapped = lesson.id === tapLessonId;
              const isLoading = loadingLessonId === lesson.id;
              const showPctBadge = isActive && pct > 0;
              const countLabel =
                lesson.problemCount > 0
                  ? pluralizeTasks(lesson.problemCount)
                  : pluralizeSteps(totalSteps);
              const diffLabel = formatDecimalComma(lesson.avgDifficulty);
              const actionPrefix = isActive ? (pct > 0 ? "Продолжить. " : "Начать. ") : "";
              const actionText = pct === 100 ? "Повторить" : pct > 0 ? "Продолжить" : "Начать";
              const showGradeTag =
                hasGradeFilter &&
                gradeFilter === "all" &&
                lesson.gradeLevel &&
                lesson.gradeLevel !== "all";

              return (
                <button
                  key={lesson.id}
                  type="button"
                  data-testid={`lesson-node-${lesson.id}`}
                  data-pct={pct}
                  aria-current={isActive ? "step" : undefined}
                  aria-label={`${actionPrefix}Модуль ${lesson.index}. ${lesson.title}. ${countLabel}. Сложность ${diffLabel}. Прогресс ${pct}%`}
                  className={`oh-module ${isActive ? "is-active" : ""} ${
                    isTapped ? "is-tap" : ""
                  } ${isLoading ? "is-loading" : ""}`}
                  onClick={() => handleClickModule(lesson)}
                >
                  <span className="oh-node">
                    <span className={`oh-node-shell ${showPctBadge ? "has-pct" : ""}`}>
                      {isTapped ? <span className="oh-ripple" aria-hidden="true" /> : null}
                      <WaveLiquid pct={pct} />
                      <span className="oh-num">{lesson.index}</span>
                      {showPctBadge ? <span className="oh-fraction">{pct}%</span> : null}
                    </span>
                  </span>

                  <span className="oh-copy">
                    <span className="oh-name">{lesson.title}</span>
                    <span className="oh-meta">
                      {showGradeTag ? (
                        <span className="oh-grade">{lesson.gradeLevel} кл.</span>
                      ) : null}
                      <span>{countLabel}</span>
                      <span className="oh-score">
                        {diffLabel}
                        <Star size={12} fill="currentColor" strokeWidth={0} aria-hidden="true" />
                      </span>
                    </span>
                    {isActive ? (
                      <span className="oh-actionline">
                        <span className="oh-resume">
                          <Play size={13} fill="currentColor" strokeWidth={0} aria-hidden="true" />
                          {actionText}
                        </span>
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <button
        type="button"
        className="oh-return"
        hidden={!showReturn || items.length === 0}
        data-testid="oh-return-btn"
        onClick={() => locate(true)}
      >
        <LocateFixed size={19} strokeWidth={2.05} aria-hidden="true" />
        К модулю
      </button>
    </div>
  );
}

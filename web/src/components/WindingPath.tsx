import { useEffect, useMemo, useRef } from "react";
import { Check, Lock } from "lucide-react";
import { ALL_GRADES } from "../access";
import { AllowedGrade, GradeLevel, Lesson } from "../types";

interface WindingPathProps {
  trackId: string;
  sectionId: string;
  lessons: Lesson[];
  completedSteps: Record<string, number[]>;
  gradeFilter: GradeLevel;
  allowedGrades?: AllowedGrade[];
  onChangeGradeFilter: (next: GradeLevel) => void;
  onSelectLesson: (lesson: Lesson) => void;
  onSwipeNext: () => void;
  onSwipePrev: () => void;
  scrollHostRef: React.RefObject<HTMLElement | null>;
}

const CANVAS_W = 360;
const X_LEFT = 82;
const X_RIGHT = 278;
const ROW_H = 158;
const PAD_BOT = 96;

interface NodePos {
  lesson: Lesson;
  x: number;
  y: number;
  isLeft: boolean;
  stepsDone: number;
  totalSteps: number;
  pct: number;
}

function pluralizeTasks(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} задача`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} задачи`;
  return `${n} задач`;
}

export function WindingPath({
  trackId,
  sectionId,
  lessons,
  completedSteps,
  gradeFilter,
  allowedGrades = ALL_GRADES,
  onChangeGradeFilter,
  onSelectLesson,
  onSwipeNext,
  onSwipePrev,
  scrollHostRef,
}: WindingPathProps) {
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const allowedGradesSet = useMemo(() => new Set<string>(allowedGrades), [allowedGrades]);
  const isGradeRestricted = allowedGrades.length < ALL_GRADES.length;

  const accessLessons = useMemo(() => {
    if (!isGradeRestricted) return lessons;
    return lessons.filter(
      (l) => !l.gradeLevel || l.gradeLevel === "all" || allowedGradesSet.has(l.gradeLevel)
    );
  }, [lessons, isGradeRestricted, allowedGradesSet]);

  const gradeOptions = useMemo<GradeLevel[]>(() => {
    const found = new Set<GradeLevel>();
    for (const l of accessLessons) {
      if (l.gradeLevel && l.gradeLevel !== "all") found.add(l.gradeLevel);
    }
    const ordered: GradeLevel[] = [];
    if (found.has("8")) ordered.push("8");
    if (found.has("9")) ordered.push("9");
    if (found.has("10")) ordered.push("10");
    if (found.has("11")) ordered.push("11");
    return ordered;
  }, [accessLessons]);

  const hasGradeBar = gradeOptions.length > 1;
  const hintTop = hasGradeBar && isGradeRestricted ? 86 : hasGradeBar || isGradeRestricted ? 56 : 16;
  const padTop = hasGradeBar && isGradeRestricted ? 178 : hasGradeBar || isGradeRestricted ? 148 : 108;

  const visibleLessons = useMemo(() => {
    if (gradeOptions.length === 0 || gradeFilter === "all") return accessLessons;
    const filterNum = Number(gradeFilter);
    return accessLessons.filter((l) => {
      if (!l.gradeLevel || l.gradeLevel === "all") return true;
      if (trackId === "zero_munic" && Number.isFinite(filterNum)) {
        return Number(l.gradeLevel) <= filterNum;
      }
      return l.gradeLevel === gradeFilter;
    });
  }, [accessLessons, gradeOptions.length, gradeFilter, trackId]);

  const totalH = Math.max(460, padTop + Math.max(visibleLessons.length - 1, 0) * ROW_H + PAD_BOT);

  const positions = useMemo<NodePos[]>(() => {
    const n = visibleLessons.length;
    return visibleLessons.map((lesson, idx) => {
      const revRow = n - 1 - idx;
      const isLeft = idx % 2 === 0;
      const x = isLeft ? X_LEFT : X_RIGHT;
      const y = padTop + revRow * ROW_H;
      const totalSteps = Math.max(1, lesson.steps.length || lesson.stepCount || 1);
      const doneArr = completedSteps[lesson.id] ?? [];
      const stepsDone = Math.min(totalSteps, new Set(doneArr).size);
      const pct = Math.round((stepsDone / totalSteps) * 100);
      return { lesson, x, y, isLeft, stepsDone, totalSteps, pct };
    });
  }, [visibleLessons, completedSteps, padTop]);

  const activeNodeIdx = useMemo(() => {
    const partial = positions.findIndex((p) => p.pct > 0 && p.pct < 100);
    if (partial !== -1) return partial;
    const firstTodo = positions.findIndex((p) => p.pct === 0);
    if (firstTodo !== -1) return firstTodo;
    return Math.max(0, positions.length - 1);
  }, [positions]);

  useEffect(() => {
    const host = scrollHostRef.current;
    if (!host || positions.length === 0) return;
    const active = positions[activeNodeIdx];
    const maxScroll = Math.max(0, totalH - host.clientHeight);
    const targetTop =
      activeNodeIdx <= 2
        ? maxScroll
        : Math.max(0, Math.min(maxScroll, active.y - host.clientHeight * 0.48));
    host.scrollTo({ top: targetTop, behavior: "auto" });
  }, [trackId, sectionId, positions.length, totalH]);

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

  return (
    <div
      className="path-wrap"
      style={{ height: `${totalH}px` }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {hasGradeBar && (
        <div className="path-grade-sticky">
          <div className="grade-filter-bar" data-testid="path-grade-filter">
            <button
              type="button"
              className={`grade-pill ${gradeFilter === "all" ? "is-active" : ""}`}
              onClick={() => onChangeGradeFilter("all")}
            >
              Все
            </button>
            {gradeOptions.map((gl) => (
              <button
                key={gl}
                type="button"
                data-testid={`path-grade-${gl}`}
                className={`grade-pill ${gradeFilter === gl ? "is-active" : ""}`}
                onClick={() => onChangeGradeFilter(gl)}
              >
                {gl} кл
              </button>
            ))}
          </div>
        </div>
      )}

      {isGradeRestricted && (
        <div
          className="path-access-note"
          style={{
            top: hasGradeBar ? 54 : 12,
            left: "50%",
            transform: "translateX(-50%)",
            width: "max-content",
          }}
          data-testid="path-grade-access-note"
        >
          <Lock size={12} />
          <span>По тарифу открыты классы: {allowedGrades.join(", ")}</span>
        </div>
      )}

      <div className="path-hint-top" style={{ top: hintTop }}>
        {visibleLessons.length > 0
          ? "Поднимайся снизу вверх или жми «>» для смены раздела"
          : "В этом разделе пока нет модулей"}
      </div>

      <svg
        className="path-svg"
        viewBox={`0 0 ${CANVAS_W} ${totalH}`}
        height={totalH}
        aria-hidden="true"
      >
        <defs>
          <marker
            id="arrow-done"
            markerWidth="12"
            markerHeight="12"
            refX="9"
            refY="6"
            orient="auto"
            markerUnits="userSpaceOnUse"
          >
            <path d="M 1 2 L 10 6 L 1 10 L 3.4 6 Z" fill="var(--sec-accent)" />
          </marker>
          <marker
            id="arrow-todo"
            markerWidth="12"
            markerHeight="12"
            refX="9"
            refY="6"
            orient="auto"
            markerUnits="userSpaceOnUse"
          >
            <path d="M 1 2 L 10 6 L 1 10 L 3.4 6 Z" fill="#94A3B8" />
          </marker>
        </defs>

        {positions.slice(0, -1).map((curr, idx) => {
          const next = positions[idx + 1];
          const isCompletedSegment = curr.pct === 100;
          const dir = curr.isLeft ? 1 : -1;

          // Cubic S-curve sweeping laterally out from curr (outside active halo) and curving cleanly up into next
          const sx = curr.x + dir * 35;
          const sy = curr.y - 45;
          const c1x = curr.x + dir * 134;
          const c1y = curr.y - 34;
          const c2x = next.x - dir * 18;
          const c2y = next.y + 104;
          const ex = next.x - dir * 18;
          const ey = next.y + 52;

          return (
            <path
              key={`${curr.lesson.id}->${next.lesson.id}`}
              d={`M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`}
              fill="none"
              stroke={isCompletedSegment ? "var(--sec-accent)" : "#94A3B8"}
              strokeWidth={isCompletedSegment ? 3.5 : 3}
              strokeDasharray={isCompletedSegment ? undefined : "7 6"}
              strokeLinecap="round"
              markerEnd={isCompletedSegment ? "url(#arrow-done)" : "url(#arrow-todo)"}
            />
          );
        })}
      </svg>

      {positions.map((node, idx) => {
        const isDone = node.pct === 100;
        const isPartial = node.pct > 0 && node.pct < 100;
        const isCurrentTarget = idx === activeNodeIdx;
        const stateClass = isDone ? "is-done" : isPartial ? "is-partial" : "is-todo";

        const clipCircleId = `circle-clip-${sectionId}-${node.lesson.index}`;
        const clipLiquidId = `liquid-clip-${sectionId}-${node.lesson.index}`;
        const waterY = 75.5 - (71 * node.pct) / 100;
        const wavePath = `M -10 ${waterY} Q 15 ${waterY - 4}, 40 ${waterY} T 90 ${waterY} L 90 90 L -10 90 Z`;

        const labelLeft = node.isLeft ? node.x + 54 : 16;

        return (
          <div key={node.lesson.id}>
            <div
              className={`node-anchor ${stateClass}`}
              style={{ left: `${node.x}px`, top: `${node.y}px` }}
            >
              <button
                type="button"
                className="node-btn"
                data-testid={`lesson-node-${node.lesson.index}`}
                onClick={() => onSelectLesson(node.lesson)}
                aria-label={`Модуль ${node.lesson.index}: ${node.lesson.title}, выполнено ${node.pct}%`}
              >
                {isCurrentTarget && !isDone && <span className="node-active-halo" aria-hidden="true" />}

                <svg className="node-face-svg" viewBox="0 0 80 80" aria-hidden="true">
                  <defs>
                    <clipPath id={clipCircleId}>
                      <circle cx="40" cy="40" r="35.5" />
                    </clipPath>
                    {isPartial && (
                      <clipPath id={clipLiquidId}>
                        <path d={wavePath} />
                      </clipPath>
                    )}
                  </defs>

                  {isDone ? (
                    <>
                      <circle
                        cx="40"
                        cy="40"
                        r="37"
                        fill="var(--sec-accent)"
                        stroke="var(--sec-dark)"
                        strokeWidth="3"
                      />
                      <path
                        d="M 18 28 A 25 25 0 0 1 42 12"
                        fill="none"
                        stroke="rgba(255,255,255,0.42)"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                      />
                      <text
                        x="40"
                        y="41.5"
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#FFFFFF"
                        fontFamily="var(--font-display)"
                        fontWeight="900"
                        fontSize="27"
                      >
                        {node.lesson.index}
                      </text>
                    </>
                  ) : isPartial ? (
                    <>
                      <circle cx="40" cy="40" r="37" fill="var(--surface)" />
                      <g clipPath={`url(#${clipCircleId})`}>
                        <path d={wavePath} fill="var(--sec-accent)" />
                        <path
                          d={`M -10 ${waterY} Q 15 ${waterY - 4}, 40 ${waterY} T 90 ${waterY}`}
                          fill="none"
                          stroke="var(--sec-bright)"
                          strokeWidth="3"
                        />
                        <text
                          x="40"
                          y="41.5"
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="var(--ink)"
                          fontFamily="var(--font-display)"
                          fontWeight="900"
                          fontSize="27"
                        >
                          {node.lesson.index}
                        </text>
                        <g clipPath={`url(#${clipLiquidId})`}>
                          <text
                            x="40"
                            y="41.5"
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#FFFFFF"
                            fontFamily="var(--font-display)"
                            fontWeight="900"
                            fontSize="27"
                          >
                            {node.lesson.index}
                          </text>
                        </g>
                      </g>
                      <circle
                        cx="40"
                        cy="40"
                        r="37"
                        fill="none"
                        stroke="var(--sec-dark)"
                        strokeWidth="3"
                      />
                    </>
                  ) : (
                    <>
                      <circle
                        cx="40"
                        cy="40"
                        r="37"
                        fill="var(--surface)"
                        stroke={isCurrentTarget ? "var(--sec-accent)" : "var(--border-strong)"}
                        strokeWidth={isCurrentTarget ? "3.2" : "3"}
                      />
                      <text
                        x="40"
                        y="41.5"
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={isCurrentTarget ? "var(--sec-ink)" : "var(--ink-muted)"}
                        fontFamily="var(--font-display)"
                        fontWeight="900"
                        fontSize="27"
                      >
                        {node.lesson.index}
                      </text>
                    </>
                  )}
                </svg>

                {isDone && (
                  <span className="node-badge-check" aria-hidden="true">
                    <Check size={13} strokeWidth={3.5} />
                  </span>
                )}
              </button>
            </div>

            <button
              type="button"
              className={`node-label ${node.isLeft ? "on-right" : "on-left"}`}
              style={{ left: `${labelLeft}px`, top: `${node.y}px` }}
              onClick={() => onSelectLesson(node.lesson)}
            >
              {isCurrentTarget && !isDone && (
                <span className="node-status-tag">
                  {isPartial ? `В процессе · ${node.pct}%` : "Следующий модуль"}
                </span>
              )}
              <span className="node-label-title">{node.lesson.title}</span>
              <span className="node-label-meta">
                {node.lesson.gradeLevel && node.lesson.gradeLevel !== "all" && (
                  <span className="meta-pill is-grade">{node.lesson.gradeLevel} кл</span>
                )}
                <span className="meta-pill">{pluralizeTasks(node.lesson.problemCount)}</span>
                <span className="meta-pill">{node.lesson.avgDifficulty.toFixed(1)}★</span>
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Calculator, Maximize2, Minimize2, Table2, X } from "lucide-react";
import { SupportChatWidget } from "../components/SupportChatWidget";
import { CalculatorTool } from "./CalculatorTool";
import { PeriodicTableTool } from "./PeriodicTableTool";
import { VtAiBubbleIcon } from "./TaskArt";
import { useTaskUi } from "./TaskUiContext";

export type ToolsPanePage = "calc" | "table" | "ai" | null;

interface TaskToolsPaneProps {
  page: ToolsPanePage;
  onChangePage: (next: ToolsPanePage) => void;
  onClose: () => void;
  returnFocusRef?: React.MutableRefObject<HTMLElement | null>;
}

export function TaskToolsPane({
  page,
  onChangePage,
  onClose,
  returnFocusRef,
}: TaskToolsPaneProps) {
  const {
    session,
    currentActivity,
    chatContextMeta,
    unreadUserChats,
    setUnreadUserChats,
    insertMassRef,
    registerEscapeLayer,
  } = useTaskUi();

  const [expanded, setExpanded] = useState(false);
  const [peek, setPeek] = useState(false);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [calcMounted, setCalcMounted] = useState(false);
  const [tableMounted, setTableMounted] = useState(false);

  const gripRef = useRef<HTMLButtonElement | null>(null);
  const paneRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<{ startY: number; startH: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (page === "calc") {
      setCalcMounted(true);
      setPeek(false);
    } else if (page === "table") {
      setTableMounted(true);
      setPeek(false);
    } else if (page === "ai") {
      setPeek(false);
    }
    setDragHeight(null);
  }, [page]);

  // Register Escape layer (priority 40: above task modal (10), below dialogs (70) and zoom (100))
  useEffect(() => {
    if (!page) return;
    return registerEscapeLayer("vt-tools-pane", 40, () => {
      onClose();
      window.requestAnimationFrame(() => {
        returnFocusRef?.current?.focus?.({ preventScroll: true });
      });
    });
  }, [page, onClose, registerEscapeLayer, returnFocusRef]);

  if (!page) return null;

  const isAi = page === "ai";
  const pageIdx = page === "calc" ? 0 : page === "table" ? 1 : 2;

  const handleInsertMass = (mass: string) => {
    setCalcMounted(true);
    onChangePage("calc");
    window.requestAnimationFrame(() => {
      insertMassRef.current?.(mass);
    });
  };

  const handleGripPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const h = paneRef.current?.offsetHeight ?? 480;
    dragStateRef.current = { startY: e.clientY, startH: h, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleGripPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const dy = e.clientY - st.startY;
    if (Math.abs(dy) > 4) {
      st.moved = true;
      if (isAi) {
        const nextH = Math.max(240, Math.min(window.innerHeight * 0.94, st.startH - dy));
        setDragHeight(nextH);
      } else {
        setPeek(dy > 45);
      }
    }
  };

  const handleGripClick = () => {
    const st = dragStateRef.current;
    dragStateRef.current = null;
    if (st?.moved) return;
    if (isAi) {
      setExpanded((v) => !v);
    } else if (window.matchMedia("(max-width: 949px)").matches) {
      setPeek((v) => !v);
    } else {
      setExpanded((v) => !v);
    }
  };

  return (
    <aside
      ref={paneRef}
      className={`vt-tools ${isAi ? "is-ai-panel" : ""} ${expanded ? "is-full" : ""} ${peek ? "is-peek" : ""}`}
      data-page={pageIdx}
      data-testid="vt-tools-pane"
      style={dragHeight ? { height: `${dragHeight}px` } : undefined}
      aria-label={isAi ? "ИИ-помощник" : "Инструменты"}
    >
      <button
        ref={gripRef}
        type="button"
        className="vt-grip"
        aria-label={peek ? "Вернуться к инструментам" : "Свернуть или развернуть панель"}
        onPointerDown={handleGripPointerDown}
        onPointerMove={handleGripPointerMove}
        onClick={handleGripClick}
      >
        <span>Вернуться к инструментам</span>
      </button>

      <div className="vt-tools-bar">
        <h2>
          {isAi ? (
            <>
              <VtAiBubbleIcon size={24} />
              <span>ИИ-помощник</span>
            </>
          ) : (
            "Инструменты"
          )}
        </h2>
        <button
          type="button"
          className="vt-tools-icon-btn vt-tools-expand-btn"
          aria-label={expanded ? "Уменьшить панель" : "Расширить панель"}
          onClick={() => {
            setDragHeight(null);
            setExpanded((v) => !v);
          }}
        >
          {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
        <button
          type="button"
          className="vt-tools-icon-btn"
          aria-label={isAi ? "Закрыть чат" : "Закрыть инструменты"}
          data-testid="vt-tools-close-btn"
          onClick={() => {
            onClose();
            window.requestAnimationFrame(() => {
              returnFocusRef?.current?.focus?.({ preventScroll: true });
            });
          }}
        >
          <X size={18} />
        </button>
      </div>

      {!isAi && (
        <div className="vt-tools-tabs" role="tablist" aria-label="Выбор инструмента">
          <button
            type="button"
            role="tab"
            aria-selected={page === "calc"}
            className={page === "calc" ? "is-active" : ""}
            data-testid="vt-tab-calc"
            onClick={() => {
              setPeek(false);
              onChangePage("calc");
            }}
          >
            <Calculator size={16} aria-hidden="true" />
            <span>Калькулятор</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={page === "table"}
            className={page === "table" ? "is-active" : ""}
            data-testid="vt-tab-table"
            onClick={() => {
              setPeek(false);
              onChangePage("table");
            }}
          >
            <Table2 size={16} aria-hidden="true" />
            <span>Таблица</span>
          </button>
        </div>
      )}

      <div className="vt-tool-body" data-testid="vt-tool-body">
        {calcMounted && (
          <div style={{ display: page === "calc" ? "flex" : "none", flexDirection: "column", height: "100%" }}>
            <CalculatorTool />
          </div>
        )}
        {tableMounted && (
          <div style={{ display: page === "table" ? "flex" : "none", flexDirection: "column", height: "100%" }}>
            <PeriodicTableTool onInsertMass={handleInsertMass} />
          </div>
        )}
        {isAi && session && (
          <SupportChatWidget
            session={session}
            contextLabel={currentActivity}
            contextMeta={chatContextMeta}
            unreadCount={unreadUserChats}
            embedded={true}
            open={true}
            hideFab={true}
            onOpenChange={(next) => {
              if (!next) onClose();
            }}
            onUnreadChange={setUnreadUserChats}
          />
        )}
      </div>
    </aside>
  );
}

import { ReactNode, useEffect, useRef } from "react";
import { LayoutGrid, X } from "lucide-react";
import { MoleculeZoomModal } from "./MoleculeZoomModal";
import { VtAiBubbleIcon, VtHeroArt, VtLandArt, VtSectionKey } from "./TaskArt";
import { TaskToolsPane, ToolsPanePage } from "./TaskToolsPane";
import { useTaskUi } from "./TaskUiContext";

interface TaskFrameProps {
  sectionKey: VtSectionKey;
  mode: "course" | "exam" | "quick" | "real" | "preview";
  ariaLabel: string;
  testId?: string;
  headerTitle: ReactNode;
  headerPos?: ReactNode;
  headerRight?: ReactNode;
  ribbon?: ReactNode;
  heroLabel?: ReactNode;
  heroTitle: ReactNode;
  heroSubtitle?: ReactNode;
  bodyRef?: React.RefObject<HTMLDivElement | null>;
  toolsPage: ToolsPanePage;
  onChangeToolsPage: (next: ToolsPanePage) => void;
  footerLeft?: ReactNode;
  footerRight?: ReactNode;
  showToolsButton?: boolean;
  showAiButton?: boolean;
  chatUnreadCount?: number;
  onRequestClose: () => void;
  children: ReactNode;
  dialogs?: ReactNode;
}

export function TaskFrame({
  sectionKey,
  mode,
  ariaLabel,
  testId,
  headerTitle,
  headerPos,
  headerRight,
  ribbon,
  heroLabel,
  heroTitle,
  heroSubtitle,
  bodyRef,
  toolsPage,
  onChangeToolsPage,
  footerLeft,
  footerRight,
  showToolsButton = true,
  showAiButton = false,
  chatUnreadCount = 0,
  onRequestClose,
  children,
  dialogs,
}: TaskFrameProps) {
  const { setChatOpen } = useTaskUi();
  const lastToolRef = useRef<"calc" | "table">("calc");
  const lastFocusRef = useRef<HTMLElement | null>(null);
  const savedScrollRef = useRef<number>(0);

  useEffect(() => {
    if (toolsPage === "calc" || toolsPage === "table") {
      lastToolRef.current = toolsPage;
    }
    setChatOpen(toolsPage === "ai");
  }, [toolsPage, setChatOpen]);

  // Clear global chatOpen when unmounting task frame
  useEffect(() => {
    return () => {
      setChatOpen(false);
    };
  }, [setChatOpen]);

  const handleToggleTools = () => {
    if (toolsPage === "calc" || toolsPage === "table") {
      onChangeToolsPage(null);
      window.requestAnimationFrame(() => {
        if (bodyRef?.current) bodyRef.current.scrollTop = savedScrollRef.current;
        lastFocusRef.current?.focus?.({ preventScroll: true });
      });
    } else {
      if (toolsPage === null && bodyRef?.current) {
        savedScrollRef.current = bodyRef.current.scrollTop;
      }
      if (document.activeElement instanceof HTMLElement) {
        lastFocusRef.current = document.activeElement;
      }
      onChangeToolsPage(lastToolRef.current);
    }
  };

  const handleToggleAi = () => {
    if (toolsPage === "ai") {
      onChangeToolsPage(null);
      window.requestAnimationFrame(() => {
        if (bodyRef?.current) bodyRef.current.scrollTop = savedScrollRef.current;
        lastFocusRef.current?.focus?.({ preventScroll: true });
      });
    } else {
      if (toolsPage === null && bodyRef?.current) {
        savedScrollRef.current = bodyRef.current.scrollTop;
      }
      if (document.activeElement instanceof HTMLElement) {
        lastFocusRef.current = document.activeElement;
      }
      onChangeToolsPage("ai");
    }
  };

  const toolsOpen = toolsPage === "calc" || toolsPage === "table";
  const aiOpen = toolsPage === "ai";

  return (
    <div
      className={`vt-root vt-mode-${mode}`}
      data-task-ui="v4"
      data-vt-section={sectionKey}
      data-tools-open={toolsPage ? "1" : "0"}
      data-tools-kind={aiOpen ? "ai" : toolsOpen ? "tools" : "none"}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      data-testid={testId}
    >
      <header className="vt-header">
        <div className="vt-headwrap">
          <div className="vt-toprow">
            <button
              type="button"
              className="vt-leave"
              onClick={onRequestClose}
              aria-label={mode === "real" ? "Закрыть задачу" : "Закрыть модуль"}
              data-testid={mode === "real" ? "real-modal-close" : "vt-close-btn"}
            >
              <X size={20} strokeWidth={2.4} />
            </button>
            <div className="vt-course-title">{headerTitle}</div>
            {headerPos && <span className="vt-pos">{headerPos}</span>}
            {headerRight && <div className="vt-head-right">{headerRight}</div>}
          </div>
          {ribbon}
        </div>
      </header>

      <div className="vt-space">
        <main className="vt-reading" ref={bodyRef} data-vt-body="">
          <VtLandArt sectionKey={sectionKey} />
          <article className="vt-paper" data-vt-fit="paper">
            <div className="vt-hero">
              <VtHeroArt sectionKey={sectionKey} />
              {heroLabel && <div className="vt-label">{heroLabel}</div>}
              <h1 className="vt-h1 lesson-h1">{heroTitle}</h1>
              {heroSubtitle && <div className="vt-hero-sub">{heroSubtitle}</div>}
            </div>
            <div className="vt-content">{children}</div>
          </article>
        </main>

        <TaskToolsPane
          page={toolsPage}
          onChangePage={onChangeToolsPage}
          onClose={() => onChangeToolsPage(null)}
          returnFocusRef={lastFocusRef}
        />
      </div>

      <footer className="vt-footer">
        <div className="vt-footwrap">
          {footerLeft}

          {showToolsButton && (
            <button
              type="button"
              className="vt-press vt-mid vt-tools-btn"
              data-testid="vt-tools-btn"
              aria-expanded={toolsOpen}
              onClick={handleToggleTools}
            >
              {toolsOpen ? <X size={18} /> : <LayoutGrid size={18} />}
              <span>{toolsOpen ? "Свернуть" : "Инструменты"}</span>
            </button>
          )}

          {showAiButton && (
            <button
              type="button"
              className="vt-press vt-ai-btn"
              data-testid={mode === "real" ? "real-ai-chat-btn" : "lesson-ai-chat-btn"}
              aria-expanded={aiOpen}
              aria-label="Чат с ИИ-помощником"
              onClick={handleToggleAi}
            >
              {aiOpen ? <X size={18} /> : <VtAiBubbleIcon size={23} />}
              <span>{aiOpen ? "Свернуть" : "ИИ-чат"}</span>
              {chatUnreadCount > 0 && !aiOpen && (
                <span className="vt-ai-badge">{chatUnreadCount > 9 ? "9+" : chatUnreadCount}</span>
              )}
            </button>
          )}

          {footerRight}
        </div>
      </footer>

      {dialogs}
      <MoleculeZoomModal />
    </div>
  );
}

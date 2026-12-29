import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppThemeMode } from "../theme";
import { AuthSession, ChatContextMeta } from "../types";
import { installTaskUiDebugHandle, readTaskUiV4Flag, writeTaskUiV4Flag } from "./flag";

export interface ZoomedMolecule {
  smiles: string;
  name?: string;
  formula?: string;
}

interface EscapeEntry {
  id: string;
  priority: number;
  handler: () => void;
}

export interface TaskUiContextValue {
  taskUiV4: boolean;
  setTaskUiV4: (next: boolean) => void;
  session: AuthSession | null;
  effectiveTheme: "light" | "dark";
  themeMode: AppThemeMode;
  onChangeTheme: (next: AppThemeMode) => void;
  chatOpen: boolean;
  setChatOpen: (next: boolean) => void;
  unreadUserChats: number;
  setUnreadUserChats: (next: number) => void;
  currentActivity: string;
  chatContextMeta?: ChatContextMeta;
  zoomMolecule: ZoomedMolecule | null;
  openMoleculeZoom: (mol: ZoomedMolecule) => void;
  closeMoleculeZoom: () => void;
  registerEscapeLayer: (id: string, priority: number, handler: () => void) => () => void;
  triggerTopEscape: () => boolean;
  hasEscapeLayer: boolean;
  insertMassRef: React.MutableRefObject<((massStr: string) => void) | null>;
  chatDraftsRef: React.MutableRefObject<Record<string, string>>;
}

const defaultCtx: TaskUiContextValue = {
  taskUiV4: false,
  setTaskUiV4: () => {},
  session: null,
  effectiveTheme: "light",
  themeMode: "light",
  onChangeTheme: () => {},
  chatOpen: false,
  setChatOpen: () => {},
  unreadUserChats: 0,
  setUnreadUserChats: () => {},
  currentActivity: "",
  chatContextMeta: undefined,
  zoomMolecule: null,
  openMoleculeZoom: () => {},
  closeMoleculeZoom: () => {},
  registerEscapeLayer: () => () => {},
  triggerTopEscape: () => false,
  hasEscapeLayer: false,
  insertMassRef: { current: null },
  chatDraftsRef: { current: {} },
};

const TaskUiContext = createContext<TaskUiContextValue>(defaultCtx);

export function useTaskUi(): TaskUiContextValue {
  return useContext(TaskUiContext);
}

interface TaskUiProviderProps {
  session: AuthSession | null;
  effectiveTheme: "light" | "dark";
  themeMode: AppThemeMode;
  onChangeTheme: (next: AppThemeMode) => void;
  chatOpen: boolean;
  setChatOpen: (next: boolean) => void;
  unreadUserChats: number;
  setUnreadUserChats: (next: number) => void;
  currentActivity: string;
  chatContextMeta?: ChatContextMeta;
  children: ReactNode;
}

export function TaskUiProvider({
  session,
  effectiveTheme,
  themeMode,
  onChangeTheme,
  chatOpen,
  setChatOpen,
  unreadUserChats,
  setUnreadUserChats,
  currentActivity,
  chatContextMeta,
  children,
}: TaskUiProviderProps) {
  const [taskUiV4, setTaskUiV4State] = useState<boolean>(() => readTaskUiV4Flag());
  const [zoomMolecule, setZoomMolecule] = useState<ZoomedMolecule | null>(null);
  const [escapeCount, setEscapeCount] = useState(0);

  const escapeStackRef = useRef<EscapeEntry[]>([]);
  const insertMassRef = useRef<((massStr: string) => void) | null>(null);
  const chatDraftsRef = useRef<Record<string, string>>({});
  const flagRef = useRef(taskUiV4);
  flagRef.current = taskUiV4;

  const setTaskUiV4 = useCallback((next: boolean) => {
    writeTaskUiV4Flag(next);
    setTaskUiV4State(next);
  }, []);

  useEffect(() => {
    installTaskUiDebugHandle(
      () => flagRef.current,
      (next) => setTaskUiV4State(next)
    );
  }, []);

  const registerEscapeLayer = useCallback((id: string, priority: number, handler: () => void) => {
    escapeStackRef.current = escapeStackRef.current.filter((e) => e.id !== id);
    escapeStackRef.current.push({ id, priority, handler });
    escapeStackRef.current.sort((a, b) => a.priority - b.priority);
    setEscapeCount(escapeStackRef.current.length);
    return () => {
      escapeStackRef.current = escapeStackRef.current.filter((e) => e.id !== id);
      setEscapeCount(escapeStackRef.current.length);
    };
  }, []);

  const triggerTopEscape = useCallback(() => {
    const stack = escapeStackRef.current;
    if (stack.length === 0) return false;
    const top = stack[stack.length - 1];
    top.handler();
    return true;
  }, []);

  // Single global Escape listener for v4 layered closing (no conflicts across modals/drawers)
  useEffect(() => {
    if (!taskUiV4 || escapeCount === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (escapeStackRef.current.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      triggerTopEscape();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [taskUiV4, escapeCount, triggerTopEscape]);

  const openMoleculeZoom = useCallback((mol: ZoomedMolecule) => {
    setZoomMolecule(mol);
  }, []);

  const closeMoleculeZoom = useCallback(() => {
    setZoomMolecule(null);
  }, []);

  // Register zoom lightbox as highest-priority Escape layer (100)
  useEffect(() => {
    if (!zoomMolecule) return;
    return registerEscapeLayer("vt-molecule-zoom", 100, closeMoleculeZoom);
  }, [zoomMolecule, registerEscapeLayer, closeMoleculeZoom]);

  const value = useMemo<TaskUiContextValue>(
    () => ({
      taskUiV4,
      setTaskUiV4,
      session,
      effectiveTheme,
      themeMode,
      onChangeTheme,
      chatOpen,
      setChatOpen,
      unreadUserChats,
      setUnreadUserChats,
      currentActivity,
      chatContextMeta,
      zoomMolecule,
      openMoleculeZoom,
      closeMoleculeZoom,
      registerEscapeLayer,
      triggerTopEscape,
      hasEscapeLayer: escapeCount > 0,
      insertMassRef,
      chatDraftsRef,
    }),
    [
      taskUiV4,
      setTaskUiV4,
      session,
      effectiveTheme,
      themeMode,
      onChangeTheme,
      chatOpen,
      setChatOpen,
      unreadUserChats,
      setUnreadUserChats,
      currentActivity,
      chatContextMeta,
      zoomMolecule,
      openMoleculeZoom,
      closeMoleculeZoom,
      registerEscapeLayer,
      triggerTopEscape,
      escapeCount,
    ]
  );

  return <TaskUiContext.Provider value={value}>{children}</TaskUiContext.Provider>;
}

// Structured expression tree supporting nested horizontal fractions with cursor navigation.

export interface FracNode {
  kind: "frac";
  id: string;
  num: ExprNode[];
  den: ExprNode[];
}

export interface TextNode {
  kind: "text";
  value: string;
}

export type ExprNode = TextNode | FracNode;

export interface CursorSegment {
  fracId: string;
  part: "num" | "den";
}

export interface ExprCursor {
  path: CursorSegment[];
  offset: number;
}

export interface ExprState {
  root: ExprNode[];
  cursor: ExprCursor;
}

const MAX_FRAC_DEPTH = 6;
const MAX_EXPR_UNITS = 160;

let idCounter = 1;
function nextFracId(): string {
  return `f${Date.now().toString(36)}_${idCounter++}`;
}

export function createEmptyExprState(): ExprState {
  return { root: [], cursor: { path: [], offset: 0 } };
}

export function createTextExprState(text: string): ExprState {
  if (!text) return createEmptyExprState();
  return {
    root: [{ kind: "text", value: text }],
    cursor: { path: [], offset: text.length },
  };
}

export function cloneNodes(nodes: ExprNode[]): ExprNode[] {
  return nodes.map((n) =>
    n.kind === "text"
      ? { kind: "text", value: n.value }
      : { kind: "frac", id: n.id, num: cloneNodes(n.num), den: cloneNodes(n.den) }
  );
}

export function listLength(nodes: ExprNode[]): number {
  let len = 0;
  for (const n of nodes) {
    len += n.kind === "text" ? n.value.length : 1;
  }
  return len;
}

export function getListAtPath(root: ExprNode[], path: CursorSegment[]): ExprNode[] | null {
  let cur = root;
  for (const seg of path) {
    const found = cur.find((n): n is FracNode => n.kind === "frac" && n.id === seg.fracId);
    if (!found) return null;
    cur = seg.part === "num" ? found.num : found.den;
  }
  return cur;
}

function normalizeNodes(nodes: ExprNode[]): ExprNode[] {
  const out: ExprNode[] = [];
  for (const n of nodes) {
    if (n.kind === "text") {
      if (!n.value) continue;
      const last = out[out.length - 1];
      if (last && last.kind === "text") {
        last.value += n.value;
      } else {
        out.push({ kind: "text", value: n.value });
      }
    } else {
      out.push({
        kind: "frac",
        id: n.id,
        num: normalizeNodes(n.num),
        den: normalizeNodes(n.den),
      });
    }
  }
  return out;
}

function replaceListAtPath(
  root: ExprNode[],
  path: CursorSegment[],
  updater: (nodes: ExprNode[]) => ExprNode[]
): ExprNode[] {
  if (path.length === 0) return normalizeNodes(updater(cloneNodes(root)));
  const [head, ...rest] = path;
  return normalizeNodes(
    cloneNodes(root).map((n) => {
      if (n.kind !== "frac" || n.id !== head.fracId) return n;
      if (head.part === "num") {
        return { ...n, num: replaceListAtPath(n.num, rest, updater) };
      }
      return { ...n, den: replaceListAtPath(n.den, rest, updater) };
    })
  );
}

// Split a node list at character/node offset into [left, right]
function splitAtOffset(nodes: ExprNode[], offset: number): [ExprNode[], ExprNode[]] {
  const left: ExprNode[] = [];
  const right: ExprNode[] = [];
  let pos = 0;
  for (const n of nodes) {
    const len = n.kind === "text" ? n.value.length : 1;
    if (pos + len <= offset) {
      left.push(n);
    } else if (pos >= offset) {
      right.push(n);
    } else if (n.kind === "text") {
      const cut = offset - pos;
      if (cut > 0) left.push({ kind: "text", value: n.value.slice(0, cut) });
      if (cut < n.value.length) right.push({ kind: "text", value: n.value.slice(cut) });
    }
    pos += len;
  }
  return [normalizeNodes(left), normalizeNodes(right)];
}

export function charBeforeCursor(state: ExprState): string | null {
  const list = getListAtPath(state.root, state.cursor.path);
  if (!list || state.cursor.offset <= 0) return null;
  const [left] = splitAtOffset(list, state.cursor.offset);
  const last = left[left.length - 1];
  if (!last) return null;
  if (last.kind === "frac") return ")";
  return last.value.slice(-1) || null;
}

export function charAfterCursor(state: ExprState): string | null {
  const list = getListAtPath(state.root, state.cursor.path);
  if (!list) return null;
  const [, right] = splitAtOffset(list, state.cursor.offset);
  const first = right[0];
  if (!first) return null;
  if (first.kind === "frac") return "(";
  return first.value.slice(0, 1) || null;
}

export function insertText(state: ExprState, text: string): ExprState {
  if (!text) return state;
  const totalLen = countExprUnits(state.root);
  if (totalLen + text.length > MAX_EXPR_UNITS) return state;
  const nextRoot = replaceListAtPath(state.root, state.cursor.path, (list) => {
    const [left, right] = splitAtOffset(list, state.cursor.offset);
    return [...left, { kind: "text", value: text }, ...right];
  });
  return {
    root: nextRoot,
    cursor: { path: state.cursor.path, offset: state.cursor.offset + text.length },
  };
}

// Pull trailing operand from left side into numerator when tapping a/b
function extractOperandForNumerator(left: ExprNode[]): [ExprNode[], ExprNode[]] {
  if (left.length === 0) return [[], []];
  const last = left[left.length - 1];
  if (last.kind === "frac") {
    return [left.slice(0, -1), [last]];
  }
  const s = last.value;
  if (!s) return [left.slice(0, -1), []];

  // Match trailing parenthesized group
  if (s.endsWith(")")) {
    let depth = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === ")") depth++;
      else if (s[i] === "(") {
        depth--;
        if (depth === 0) {
          // Include function name right before '('
          let start = i;
          const prefix = s.slice(0, i);
          const fnMatch = prefix.match(/(?:asin|acos|atan|sin|cos|tan|log|ln|sqrt)$/);
          if (fnMatch) start = i - fnMatch[0].length;
          const rem = s.slice(0, start);
          const numText = s.slice(start);
          const newLeft = rem
            ? [...left.slice(0, -1), { kind: "text" as const, value: rem }]
            : left.slice(0, -1);
          return [newLeft, [{ kind: "text", value: numText }]];
        }
      }
    }
  }

  // Match trailing Ans, π, e, or number
  const m = s.match(/(?:Ans|π|e|(?:\d+[.,]?\d*|[.,]\d+))$/);
  if (m) {
    const start = s.length - m[0].length;
    const rem = s.slice(0, start);
    const newLeft = rem
      ? [...left.slice(0, -1), { kind: "text" as const, value: rem }]
      : left.slice(0, -1);
    return [newLeft, [{ kind: "text", value: m[0] }]];
  }

  return [left, []];
}

export function insertFraction(state: ExprState): ExprState {
  if (state.cursor.path.length >= MAX_FRAC_DEPTH) return state;
  const fracId = nextFracId();
  let placedNum = false;

  const nextRoot = replaceListAtPath(state.root, state.cursor.path, (list) => {
    const [left, right] = splitAtOffset(list, state.cursor.offset);
    const [remLeft, numNodes] = extractOperandForNumerator(left);
    placedNum = numNodes.length > 0;
    const frac: FracNode = {
      kind: "frac",
      id: fracId,
      num: numNodes,
      den: [],
    };
    return [...remLeft, frac, ...right];
  });

  // If we lifted an operand into numerator, place cursor right in denominator; else in numerator
  return {
    root: nextRoot,
    cursor: {
      path: [...state.cursor.path, { fracId, part: placedNum ? "den" : "num" }],
      offset: 0,
    },
  };
}

export function moveLeft(state: ExprState): ExprState {
  const { path, offset } = state.cursor;
  const list = getListAtPath(state.root, path);
  if (!list) return { ...state, cursor: { path: [], offset: listLength(state.root) } };

  if (offset > 0) {
    const [left] = splitAtOffset(list, offset);
    const last = left[left.length - 1];
    if (last && last.kind === "frac") {
      // Enter denominator at the end
      return {
        root: state.root,
        cursor: {
          path: [...path, { fracId: last.id, part: "den" }],
          offset: listLength(last.den),
        },
      };
    }
    return { root: state.root, cursor: { path, offset: offset - 1 } };
  }

  // At start of a fraction part
  if (path.length > 0) {
    const lastSeg = path[path.length - 1];
    const parentPath = path.slice(0, -1);
    const parentList = getListAtPath(state.root, parentPath) || [];
    const fracNode = parentList.find(
      (n): n is FracNode => n.kind === "frac" && n.id === lastSeg.fracId
    );
    if (lastSeg.part === "den" && fracNode) {
      return {
        root: state.root,
        cursor: {
          path: [...parentPath, { fracId: lastSeg.fracId, part: "num" }],
          offset: listLength(fracNode.num),
        },
      };
    }
    // Exit fraction to the left
    let pos = 0;
    for (const n of parentList) {
      if (n.kind === "frac" && n.id === lastSeg.fracId) break;
      pos += n.kind === "text" ? n.value.length : 1;
    }
    return { root: state.root, cursor: { path: parentPath, offset: pos } };
  }

  return state;
}

export function moveRight(state: ExprState): ExprState {
  const { path, offset } = state.cursor;
  const list = getListAtPath(state.root, path);
  if (!list) return { ...state, cursor: { path: [], offset: listLength(state.root) } };

  const total = listLength(list);
  if (offset < total) {
    const [, right] = splitAtOffset(list, offset);
    const first = right[0];
    if (first && first.kind === "frac") {
      // Enter numerator at offset 0
      return {
        root: state.root,
        cursor: {
          path: [...path, { fracId: first.id, part: "num" }],
          offset: 0,
        },
      };
    }
    return { root: state.root, cursor: { path, offset: offset + 1 } };
  }

  // At end of a fraction part
  if (path.length > 0) {
    const lastSeg = path[path.length - 1];
    const parentPath = path.slice(0, -1);
    if (lastSeg.part === "num") {
      return {
        root: state.root,
        cursor: {
          path: [...parentPath, { fracId: lastSeg.fracId, part: "den" }],
          offset: 0,
        },
      };
    }
    const parentList = getListAtPath(state.root, parentPath) || [];
    let pos = 0;
    for (const n of parentList) {
      pos += n.kind === "text" ? n.value.length : 1;
      if (n.kind === "frac" && n.id === lastSeg.fracId) break;
    }
    return { root: state.root, cursor: { path: parentPath, offset: pos } };
  }

  return state;
}

export function deleteBack(state: ExprState): ExprState {
  const { path, offset } = state.cursor;
  const list = getListAtPath(state.root, path);
  if (!list) return createEmptyExprState();

  if (offset > 0) {
    const [left, right] = splitAtOffset(list, offset);
    const last = left[left.length - 1];
    if (last && last.kind === "frac") {
      if (listLength(last.num) === 0 && listLength(last.den) === 0) {
        const nextRoot = replaceListAtPath(state.root, path, () => [
          ...left.slice(0, -1),
          ...right,
        ]);
        return { root: nextRoot, cursor: { path, offset: offset - 1 } };
      }
      // Step into denominator end so user deletes safely
      return {
        root: state.root,
        cursor: {
          path: [...path, { fracId: last.id, part: "den" }],
          offset: listLength(last.den),
        },
      };
    }
    if (last && last.kind === "text") {
      const nextLeft = [
        ...left.slice(0, -1),
        ...(last.value.length > 1
          ? [{ kind: "text" as const, value: last.value.slice(0, -1) }]
          : []),
      ];
      const nextRoot = replaceListAtPath(state.root, path, () => [...nextLeft, ...right]);
      return { root: nextRoot, cursor: { path, offset: offset - 1 } };
    }
    return state;
  }

  // Offset is 0 inside a fraction: unwrap empty fraction or move back to numerator
  if (path.length > 0) {
    const lastSeg = path[path.length - 1];
    const parentPath = path.slice(0, -1);
    const parentList = getListAtPath(state.root, parentPath) || [];
    const fracNode = parentList.find(
      (n): n is FracNode => n.kind === "frac" && n.id === lastSeg.fracId
    );
    if (!fracNode) return state;

    if (lastSeg.part === "den" && listLength(fracNode.den) === 0) {
      // Unwrap fraction, keeping numerator contents
      let insertOffset = 0;
      const nextRoot = replaceListAtPath(state.root, parentPath, (pList) => {
        const out: ExprNode[] = [];
        for (const n of pList) {
          if (n.kind === "frac" && n.id === lastSeg.fracId) {
            insertOffset = listLength(out) + listLength(n.num);
            out.push(...n.num);
          } else {
            out.push(n);
          }
        }
        return out;
      });
      return { root: nextRoot, cursor: { path: parentPath, offset: insertOffset } };
    }

    if (lastSeg.part === "num" && listLength(fracNode.num) === 0) {
      let insertOffset = 0;
      const nextRoot = replaceListAtPath(state.root, parentPath, (pList) => {
        const out: ExprNode[] = [];
        for (const n of pList) {
          if (n.kind === "frac" && n.id === lastSeg.fracId) {
            insertOffset = listLength(out);
            out.push(...n.den);
          } else {
            out.push(n);
          }
        }
        return out;
      });
      return { root: nextRoot, cursor: { path: parentPath, offset: insertOffset } };
    }

    return moveLeft(state);
  }

  return state;
}

export function countExprUnits(nodes: ExprNode[]): number {
  let c = 0;
  for (const n of nodes) {
    if (n.kind === "text") c += n.value.length;
    else c += 2 + countExprUnits(n.num) + countExprUnits(n.den);
  }
  return c;
}

export function serializeToExpr(nodes: ExprNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.kind === "text") {
      out += n.value;
    } else {
      const numStr = serializeToExpr(n.num).trim();
      const denStr = serializeToExpr(n.den).trim();
      if (!numStr) throw new Error("Заполните числитель дроби");
      if (!denStr) throw new Error("Заполните знаменатель дроби");
      out += `((${numStr})/(${denStr}))`;
    }
  }
  return out;
}

export function serializeToReadable(nodes: ExprNode[]): string {
  let out = "";
  for (const n of nodes) {
    if (n.kind === "text") {
      out += n.value;
    } else {
      const numStr = serializeToReadable(n.num);
      const denStr = serializeToReadable(n.den);
      out += `(${numStr || "□"})/(${denStr || "□"})`;
    }
  }
  return out;
}

export function isExprEmpty(nodes: ExprNode[]): boolean {
  return countExprUnits(nodes) === 0;
}

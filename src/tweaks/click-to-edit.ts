import type { Tweak } from "./types";

const LEAF = "[data-content-editable-leaf]";
const BLOCK = ".notion-page-content [data-block-id]";
/** Things inside a block that do something on their own when clicked. */
const CONTROL = [
  LEAF,
  "[contenteditable=false]",
  "a",
  "button",
  "input",
  "label",
  "[role=button]",
  "[role=checkbox]",
  "img",
  "video",
  "audio",
  "iframe",
].join(",");

/** The block's own text leaves, not those of blocks nested inside it. */
function ownLeaves(block: Element): HTMLElement[] {
  return [...block.querySelectorAll<HTMLElement>(LEAF)].filter(
    (leaf) => leaf.isContentEditable && leaf.closest("[data-block-id]") === block,
  );
}

function distance(rect: DOMRect, x: number, y: number): number {
  const dx = Math.max(rect.left - x, 0, x - rect.right);
  const dy = Math.max(rect.top - y, 0, y - rect.bottom);
  return Math.hypot(dx, dy);
}

/**
 * The text leaf a click at (x, y) on `target` should edit: the nearest leaf of the block under
 * the pointer, when the click landed in the block but outside its text. `null` leaves the click
 * to Notion.
 */
export function leafForClick(target: Element, x: number, y: number): HTMLElement | null {
  if (target.closest(CONTROL)) return null;
  const block = target.closest(BLOCK);
  if (!block) return null;
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const leaf of ownLeaves(block)) {
    const d = distance(leaf.getBoundingClientRect(), x, y);
    if (d < bestDistance) {
      best = leaf;
      bestDistance = d;
    }
  }
  return best;
}

function caretFromPoint(x: number, y: number): Range | null {
  if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
  const position = document.caretPositionFromPoint?.(x, y);
  if (!position) return null;
  const range = document.createRange();
  range.setStart(position.offsetNode, position.offset);
  return range;
}

/** A caret in `leaf` as close to (x, y) as its text allows. */
function caretNear(leaf: HTMLElement, x: number, y: number): Range {
  const rect = leaf.getBoundingClientRect();
  const style = getComputedStyle(leaf);
  const line = Number.parseFloat(style.lineHeight) || 20;
  const top = rect.top + (Number.parseFloat(style.paddingTop) || 0) + line / 2;
  const bottom = rect.bottom - (Number.parseFloat(style.paddingBottom) || 0) - line / 2;
  const left = rect.left + (Number.parseFloat(style.paddingLeft) || 0) + 1;
  const right = rect.right - (Number.parseFloat(style.paddingRight) || 0) - 1;
  // Aim at the middle of the first or last line; a point in the leaf's padding has no caret.
  const point = caretFromPoint(
    Math.min(Math.max(x, left), Math.max(left, right)),
    Math.min(Math.max(y, top), Math.max(top, bottom)),
  );
  if (point && leaf.contains(point.startContainer)) return point;
  const range = document.createRange();
  range.selectNodeContents(leaf);
  range.collapse(y < rect.top + rect.height / 2);
  return range;
}

/**
 * Notion selects the whole block when a click lands in its padding instead of its text, so text
 * has to be hit exactly to edit it. This puts the caret in the nearest text instead and keeps
 * block selection for the drag handle (and drags that start outside blocks).
 */
export const clickToEdit: Tweak = {
  id: "click-to-edit",
  name: "Click to edit",
  description: "Clicking beside a block's text edits it instead of selecting the block",
  run: () => {
    // The leaf and caret anchor of the click being redirected, from pointerdown to click.
    let active: { leaf: HTMLElement; anchor: Range } | null = null;

    const select = (anchor: Range, focus: Range) => {
      document
        .getSelection()
        ?.setBaseAndExtent(
          anchor.startContainer,
          anchor.startOffset,
          focus.startContainer,
          focus.startOffset,
        );
    };

    const onPointerDown = (event: PointerEvent) => {
      active = null;
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const leaf = leafForClick(event.target, event.clientX, event.clientY);
      if (!leaf) return;
      active = { leaf, anchor: caretNear(leaf, event.clientX, event.clientY) };
      // Not preventDefault: that would cancel the mousedown that follows.
      event.stopImmediatePropagation();
    };

    const onMouseDown = (event: MouseEvent) => {
      if (!active) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      active.leaf.focus({ preventScroll: true });
      select(active.anchor, active.anchor);
    };

    // A drag from the padding selects text, as one from inside the text would.
    const onPointerMove = (event: PointerEvent) => {
      if (!active || !(event.buttons & 1)) return;
      const focus = caretFromPoint(event.clientX, event.clientY);
      if (focus) select(active.anchor, focus);
    };

    // Notion selects the block on the rest of the click, so that has to be kept from it too.
    const swallow = (event: Event) => {
      // A drag can end without a click; a keyboard click (detail 0) is never part of this one.
      if (!active || (event instanceof MouseEvent && event.type === "click" && !event.detail)) {
        return;
      }
      event.stopImmediatePropagation();
      if (event.type === "click") active = null;
    };

    // Window capture listeners added at document-start run before Notion's own.
    const listeners: [string, EventListener][] = [
      ["pointerdown", onPointerDown as EventListener],
      ["mousedown", onMouseDown as EventListener],
      ["pointermove", onPointerMove as EventListener],
      ["pointerup", swallow],
      ["mouseup", swallow],
      ["click", swallow],
    ];
    for (const [type, listener] of listeners) window.addEventListener(type, listener, true);
    return () => {
      for (const [type, listener] of listeners) window.removeEventListener(type, listener, true);
      active = null;
    };
  },
};

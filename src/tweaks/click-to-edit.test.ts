// @vitest-environment happy-dom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clickToEdit, leafForClick } from "./click-to-edit";

function rect(top: number, bottom: number): DOMRect {
  return {
    top,
    bottom,
    left: 0,
    right: 500,
    x: 0,
    y: top,
    width: 500,
    height: bottom - top,
  } as DOMRect;
}

function page(html: string) {
  document.body.innerHTML = `<div class="notion-page-content">${html}</div>`;
  for (const leaf of document.querySelectorAll<HTMLElement>("[data-content-editable-leaf]")) {
    leaf.contentEditable = "true";
    const [top = 0, bottom = 20] = (leaf.dataset.rect ?? "0,20").split(",").map(Number);
    leaf.getBoundingClientRect = () => rect(top, bottom);
  }
}

const $ = (selector: string) => document.querySelector(selector) as HTMLElement;

describe("leafForClick", () => {
  it("picks the block's own leaf for a click in its padding", () => {
    page(
      `<div data-block-id="a"><div class="pad"><div id="t" data-content-editable-leaf>Hi</div></div></div>`,
    );
    expect(leafForClick($(".pad"), 10, -3)).toBe($("#t"));
  });

  it("leaves clicks in the text, on controls and outside blocks to Notion", () => {
    page(
      `<div data-block-id="a"><div data-content-editable-leaf>Hi</div>` +
        `<div role="button" class="toggle"></div><div contenteditable="false"><span class="atom"></span></div></div>` +
        `<div class="gap"></div>`,
    );
    expect(leafForClick($("[data-content-editable-leaf]"), 0, 0)).toBeNull();
    expect(leafForClick($(".toggle"), 0, 0)).toBeNull();
    expect(leafForClick($(".atom"), 0, 0)).toBeNull();
    expect(leafForClick($(".gap"), 0, 0)).toBeNull();
  });

  it("ignores blocks without text and leaves of nested blocks", () => {
    page(
      `<div data-block-id="img" class="img-pad"></div>` +
        `<div data-block-id="a"><div id="own" data-content-editable-leaf data-rect="0,20">A</div>` +
        `<div class="pad"></div>` +
        `<div data-block-id="b"><div data-content-editable-leaf data-rect="20,40">B</div></div></div>`,
    );
    expect(leafForClick($(".img-pad"), 0, 0)).toBeNull();
    expect(leafForClick($(".pad"), 10, 38)).toBe($("#own"));
  });

  it("picks the nearest of several leaves", () => {
    page(
      `<div data-block-id="row" class="row">` +
        `<div id="one" data-content-editable-leaf data-rect="0,20"></div>` +
        `<div id="two" data-content-editable-leaf data-rect="30,50"></div></div>`,
    );
    expect(leafForClick($(".row"), 10, 45)).toBe($("#two"));
  });
});

describe("clickToEdit", () => {
  let stop: (() => void) | undefined;
  const seen = vi.fn();
  const types = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];

  beforeAll(() => {
    stop = clickToEdit.run({
      getOption: <T>() => undefined as T,
      onOptionChange: () => () => {},
      setNotice: () => {},
    });
    for (const type of types) document.addEventListener(type, seen, true);
  });
  afterAll(() => {
    stop?.();
    for (const type of types) document.removeEventListener(type, seen, true);
  });
  beforeEach(() => {
    seen.mockClear();
    page(
      `<div data-block-id="a"><div class="pad"><div data-content-editable-leaf>Hi</div></div></div>`,
    );
  });

  function click(target: Element) {
    const init = { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: -3 };
    target.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse" }));
    const down = new MouseEvent("mousedown", init);
    target.dispatchEvent(down);
    target.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse" }));
    target.dispatchEvent(new MouseEvent("mouseup", init));
    target.dispatchEvent(new MouseEvent("click", { ...init, detail: 1 }));
    return down;
  }

  it("keeps a click in a block's padding from Notion and puts the caret in its text", () => {
    const down = click($(".pad"));
    expect(seen).not.toHaveBeenCalled();
    expect(down.defaultPrevented).toBe(true);
    const leaf = $("[data-content-editable-leaf]");
    expect(leaf.contains(document.getSelection()?.focusNode ?? null)).toBe(true);
  });

  it("passes clicks in the text through", () => {
    const down = click($("[data-content-editable-leaf]"));
    expect(seen).toHaveBeenCalledTimes(types.length);
    expect(down.defaultPrevented).toBe(false);
  });
});

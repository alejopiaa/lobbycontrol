import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";

afterEach(() => {
  window.sessionStorage.clear();
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }),
});

class ResizeObserverMock {
  public observe(): void {}
  public unobserve(): void {}
  public disconnect(): void {}
}

Object.defineProperty(window, "ResizeObserver", { writable: true, value: ResizeObserverMock });
Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
  configurable: true,
  value: () => null,
});
Object.defineProperty(Element.prototype, "scrollIntoView", {
  configurable: true,
  writable: true,
  value: () => undefined,
});
Object.defineProperty(Element.prototype, "hasPointerCapture", {
  configurable: true,
  writable: true,
  value: () => false,
});
Object.defineProperty(Element.prototype, "setPointerCapture", {
  configurable: true,
  writable: true,
  value: () => undefined,
});
Object.defineProperty(Element.prototype, "releasePointerCapture", {
  configurable: true,
  writable: true,
  value: () => undefined,
});

const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

// JSDOM carece de motor de layout CSS; entrega dimensiones no nulas a contenedores de Recharts.
Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
  configurable: true,
  writable: true,
  value(this: HTMLElement): DOMRect {
    const rect = originalGetBoundingClientRect.call(this);
    if (
      rect.width === 0 &&
      rect.height === 0 &&
      this.classList.contains("recharts-responsive-container")
    ) {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 640,
        bottom: 240,
        width: 640,
        height: 240,
        toJSON: () => ({}),
      } as DOMRect;
    }
    return rect;
  },
});

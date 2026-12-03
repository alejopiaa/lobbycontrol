import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync(
  path.resolve(process.cwd(), "apps/desktop/renderer/src/styles.css"),
  "utf8",
);

function variables(selector: string): Readonly<Record<string, string>> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const body = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1];
  if (!body) throw new Error(`No se encontró el bloque ${selector}.`);
  return Object.fromEntries(
    [...body.matchAll(/--([a-z0-9-]+):\s*(#[a-f0-9]{6});/gi)].map((match) => [match[1], match[2]]),
  );
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
}

function contrast(first: string, second: string): number {
  const light = Math.max(luminance(first), luminance(second));
  const dark = Math.min(luminance(first), luminance(second));
  return (light + 0.05) / (dark + 0.05);
}

const pairs = [
  ["foreground", "background"],
  ["muted-foreground", "background"],
  ["primary-foreground", "primary"],
  ["danger-foreground", "danger"],
  ["success-strong", "success-soft"],
  ["warning-strong", "warning-soft"],
  ["info-strong", "info-soft"],
] as const;

describe("contraste de tokens", () => {
  for (const selector of [":root", ".dark"]) {
    it(`${selector} cumple 4.5:1 en pares de texto`, () => {
      const tokens = variables(selector);
      for (const [foreground, background] of pairs) {
        expect(
          contrast(tokens[foreground] ?? "", tokens[background] ?? ""),
          `${foreground} sobre ${background}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

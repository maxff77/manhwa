import { expect, test } from "@playwright/test";

import { tramosOf } from "../src/lib/tramos";

const hasta = (n: number, desde = 1) => Array.from({ length: n - desde + 1 }, (_, i) => ({ number: desde + i }));
const labels = (chapters: { number: number }[]) => tramosOf(chapters).map((tramo) => tramo.label);

test("los tramos van de 50 en 50 por número, del más nuevo al más viejo", () => {
  expect(labels(hasta(199))).toEqual(["199–151", "150–101", "100–51", "50–1"]);
  // Hasta 50 Capítulos hay uno solo, empiece donde empiece la numeración.
  expect(labels(hasta(50))).toEqual(["50–1"]);
  expect(labels(hasta(80, 41))).toEqual(["80–41"]);
  expect(labels([{ number: 7 }])).toEqual(["7"]);
});

test("un tramo nuevo casi vacío se une al siguiente", () => {
  expect(labels(hasta(203))).toEqual(["203–151", "150–101", "100–51", "50–1"]);
  expect(labels(hasta(210))[0]).toBe("210–201");
});

test("decimales, prólogo y huecos no pierden ni repiten Capítulos", () => {
  const chapters = [...hasta(120), { number: 0 }, { number: 50.5 }, { number: 100.01 }, { number: 300 }];
  const tramos = tramosOf(chapters);
  expect(tramos.map((tramo) => tramo.label)).toEqual(["300–101", "100–51", "50–0"]);
  expect(tramos.flatMap((tramo) => tramo.chapters.map((c) => c.number))).toEqual(
    chapters.map((c) => c.number).sort((a, b) => b - a),
  );
});

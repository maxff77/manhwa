import { expect, test } from "@playwright/test";

import { formatComment, hasLink, outsideLinks, parseComment, plainComment, safeHref, type Span, toLines } from "../src/lib/comment-format";
import { mentionedIn } from "../src/lib/mentions";

/** Junta trozos vecinos con el mismo formato y quita el de los espacios, que no se ve. */
const seen = (lines: Span[][]) =>
  lines.map((line) =>
    line.flatMap(({ text, bold, italic, href, spoiler }) =>
      [...text].map((c) => (/\s/.test(c) ? `${c}|||${href ?? ""}|${!!spoiler}` : `${c}|${!!bold}|${!!italic}|${href ?? ""}|${!!spoiler}`)),
    ),
  );

test("lo que se ve en el editor es lo que se lee después de guardarlo", () => {
  const casos: Span[][][] = [
    [[{ text: "hola " }, { text: "mundo", bold: true }, { text: "!" }]],
    [[{ text: "a", bold: true }, { text: "b", italic: true }, { text: "c", bold: true, italic: true }, { text: "d" }]],
    [[{ text: "a", italic: true }, { text: "b", bold: true, italic: true }, { text: "c", italic: true }]],
    [[{ text: "con espacio ", bold: true }, { text: " y sigue", italic: true }]],
    [[{ text: "2 * 3 * 4 y **nada** [x](https://a.b) >!no!< \\ fin\\" }]],
    [[{ text: "¡muere!", spoiler: true }, { text: "<" }, { text: "o", spoiler: true, bold: true }]],
    [[{ text: "mira " }, { text: "es", href: "https://a.com/x" }, { text: "to", href: "https://a.com/x", bold: true }, { text: "*" }]],
    [[{ text: "a", href: "https://a.com/" }, { text: "b", href: "https://b.com/", spoiler: true }]],
    [[{ text: "una" }], [], [{ text: "otra", italic: true }]],
  ];
  for (const caso of casos) expect(seen(toLines(formatComment(caso))), formatComment(caso)).toEqual(seen(caso));
});

test("cualquier combinación de formato sobrevive a guardarse y volver a abrirse", () => {
  // Semilla fija: si falla, falla siempre igual.
  let seed = 7;
  const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const trozos = ["a", "*", "**", " ", "!", "<", ">", "!<", ">!", "\\", "[", "](", "]", "ñ", " b ", "@ana_", "_"];
  for (let i = 0; i < 4000; i++) {
    const line: Span[] = Array.from({ length: 1 + pick(6) }, () => ({
      text: trozos[pick(trozos.length)] + trozos[pick(trozos.length)],
      bold: pick(2) === 0,
      italic: pick(2) === 0,
      spoiler: pick(4) === 0,
      href: pick(5) === 0 ? "https://a.com/x" : undefined,
    }));
    const body = formatComment([line]);
    expect(seen(toLines(body)), JSON.stringify({ line, body })).toEqual(seen([line]));
  }
});

test("lo escrito antes del formato se sigue leyendo como texto", () => {
  for (const texto of ["2 * 3 = 6", "nota: *", "**", "a_b_c", "[sin enlace]", "[x](javascript:alert(1))", ">! sin cerrar", "https://a.com/x"]) {
    expect(plainComment(texto)).toBe(texto);
    expect(hasLink(texto)).toBe(false);
  }
  expect(parseComment("ojo >!dos\nlíneas!< fin").map((b) => b.spoiler)).toEqual([false, true, false]);
});

test("solo se enlaza http(s) y una dirección no menciona a nadie", () => {
  expect(safeHref("javascript:alert(1)")).toBeNull();
  expect(safeHref("data:text/html,x")).toBeNull();
  expect(safeHref("no es una dirección")).toBeNull();
  expect(safeHref("https://a.com/x_(y)*[z]")).toBe("https://a.com/x_%28y%29%2A%5Bz%5D");
  expect(hasLink("[a](https://a.com/@beto)")).toBe(true);
  expect(outsideLinks("[a](https://a.com/@beto) @ana")).not.toContain("beto");
  expect(mentionedIn("[@caro](https://a.com/@beto) y **@ana**")).toEqual(["ana"]);
  expect(plainComment("**hola** *tú* >!muere!< [aquí](https://a.com/)")).toBe("hola tú [spoiler] aquí");
});

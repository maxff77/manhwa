/**
 * El formato de un Comentario, guardado como texto con marcas (docs/specs/comments.md):
 * `**negrita**`, `*cursiva*`, `[texto](https://…)` y `>!spoiler!<`. Una `\` delante deja la
 * marca como texto. Lo usan el servidor y el navegador: aquí no entra ni la base ni el editor.
 */
/** Tope de un Comentario, marcas incluidas. */
export const MAX_BODY = 2000;

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
}
/** Un trozo seguido, enlazado o no. */
export interface Piece {
  href?: string;
  runs: Run[];
}
export interface Block {
  spoiler: boolean;
  pieces: Piece[];
}
/** Una línea del editor: texto con todo su formato encima. */
export interface Span extends Run {
  href?: string;
  spoiler?: boolean;
}

// Lo escapado viaja como carácter de uso privado: así ninguna expresión lo toma por marca.
const SPECIAL = "\\*[]>!<";
const hide = (text: string) => text.replace(/\\([\\*[\]>!<])/g, (_, c: string) => String.fromCharCode(0xe000 + SPECIAL.indexOf(c)));
const show = (text: string) => text.replace(/[\ue000-\ue006]/g, (c) => SPECIAL[c.charCodeAt(0) - 0xe000]);
const escape = (text: string) => text.replace(/[\\*[\]]|>(?=!)|!(?=<)/g, "\\$&");

/** La dirección normalizada si es http(s); null si no se puede enlazar. Sin caracteres que rompan la marca. */
export function safeHref(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href.replace(/[()[\]\\*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  } catch {
    return null;
  }
}

/** `**` y `*` abren y cierran; sin pareja en su línea, o seguidas de espacio al abrir, son texto. */
function runsOf(text: string): Run[] {
  const tokens = text.split(/(\*\*|\*)/);
  const runs: Run[] = [];
  const on = { "**": false, "*": false };
  const add = (chunk: string) => {
    if (!chunk) return;
    const last = runs.at(-1);
    if (last && Boolean(last.bold) === on["**"] && Boolean(last.italic) === on["*"]) last.text += show(chunk);
    else runs.push({ text: show(chunk), ...(on["**"] && { bold: true }), ...(on["*"] && { italic: true }) });
  };
  tokens.forEach((token, i) => {
    if (token !== "**" && token !== "*") return add(token);
    if (on[token]) return void (on[token] = false);
    const line = tokens.slice(i + 1).join("\0").split("\n")[0].split("\0");
    const opens = /^\S/.test(line.join("")) && line.lastIndexOf(token) > 0;
    if (opens) on[token] = true;
    else add(token);
  });
  return runs;
}

function piecesOf(text: string): Piece[] {
  // Dos grupos de captura: cada tres trozos hay texto suelto, etiqueta y dirección.
  const parts = text.split(/\[([^[\]\n]+)\]\((https?:\/\/[^\s()[\]]+)\)/i);
  const pieces: Piece[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    if (parts[i]) pieces.push({ runs: runsOf(parts[i]) });
    if (i + 1 >= parts.length) break;
    const href = safeHref(show(parts[i + 2]));
    pieces.push(href ? { href, runs: runsOf(parts[i + 1]) } : { runs: [{ text: show(`[${parts[i + 1]}](${parts[i + 2]})`) }] });
  }
  return pieces;
}

export function parseComment(body: string): Block[] {
  return hide(body)
    .split(/>!([\s\S]+?)!</)
    .map((text, i) => ({ spoiler: i % 2 === 1, pieces: piecesOf(text) }))
    .filter((block) => block.pieces.length > 0);
}

const textOf = (pieces: Piece[]) => pieces.flatMap((piece) => piece.runs.map((run) => run.text)).join("");

/** Sin marcas, para extractos: cada spoiler sale como `[spoiler]`. */
export const plainComment = (body: string) =>
  parseComment(body)
    .map((block) => (block.spoiler ? "[spoiler]" : textOf(block.pieces)))
    .join("");

export const hasLink = (body: string) => parseComment(body).some((block) => block.pieces.some((piece) => piece.href));

/** Lo escrito fuera de enlaces: un `@` dentro de una dirección no menciona a nadie. */
export const outsideLinks = (body: string) =>
  parseComment(body)
    .map((block) => block.pieces.map((piece) => (piece.href ? " " : textOf([piece]))).join(""))
    .join(" ");

/** Las líneas de un Comentario para cargarlas en el editor. */
export function toLines(body: string): Span[][] {
  const lines: Span[][] = [[]];
  for (const { spoiler, pieces } of parseComment(body)) {
    for (const { href, runs } of pieces) {
      for (const run of runs) {
        run.text.split("\n").forEach((text, i) => {
          if (i > 0) lines.push([]);
          if (text) lines.at(-1)!.push({ ...run, text, ...(href && { href }), ...(spoiler && { spoiler }) });
        });
      }
    }
  }
  return lines;
}

/** Trozos seguidos con el mismo valor. */
function group<T, K>(items: T[], key: (item: T) => K): { key: K; items: T[] }[] {
  const groups: { key: K; items: T[] }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.key === key(item)) last.items.push(item);
    else groups.push({ key: key(item), items: [item] });
  }
  return groups;
}

function marked(spans: Span[]): string {
  let out = "";
  let bold = false;
  let italic = false;
  const to = (nextBold: boolean, nextItalic: boolean) => {
    if (nextBold !== bold) out += "**";
    if (nextItalic !== italic) out += "*";
    bold = nextBold;
    italic = nextItalic;
  };
  for (const span of spans) {
    // El espacio de los bordes queda fuera de la marca: `** así**` no abriría.
    const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(span.text)!;
    if (before) to(false, false);
    out += before;
    if (middle) to(Boolean(span.bold), Boolean(span.italic));
    out += escape(middle);
    if (after) to(false, false);
    out += after;
  }
  to(false, false);
  return out;
}

/** El inverso de `toLines`: de lo que hay en el editor al texto que se guarda. */
export const formatComment = (lines: Span[][]) =>
  lines
    .map((line) =>
      group(line, (span) => Boolean(span.spoiler))
        .map(({ key: spoiler, items }) => {
          const inside = group(items, (span) => span.href)
            .map(({ key: href, items: linked }) => (href ? `[${marked(linked)}](${href})` : marked(linked)))
            .join("");
          return spoiler ? `>!${inside}!<` : inside;
        })
        .join(""),
    )
    .join("\n");

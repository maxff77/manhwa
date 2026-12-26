import { Editor, Extension, Mark, markInputRule } from "@tiptap/core";
import { Bold } from "@tiptap/extension-bold";
import { Document } from "@tiptap/extension-document";
import { Italic } from "@tiptap/extension-italic";
import { Link } from "@tiptap/extension-link";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { UndoRedo } from "@tiptap/extensions";
import { Fragment, Slice } from "@tiptap/pm/model";

import { formatComment, safeHref, type Span, toLines } from "@/lib/comment-format";

/**
 * El editor de Comentarios. Pesa más que el resto del Hilo junto: solo se importa con
 * `import()`, al tocar el campo. Cada línea del texto es un párrafo.
 */
const Spoiler = Mark.create({
  name: "spoiler",
  parseHTML: () => [{ tag: "span[data-spoiler]" }],
  renderHTML: () => ["span", { "data-spoiler": "" }, 0],
  // Quien ya se sabe la marca la puede seguir escribiendo.
  addInputRules() {
    return [markInputRule({ find: />!([^!<>]+)!<$/, type: this.type })];
  },
});

const docOf = (body: string) => ({
  type: "doc",
  content: toLines(body).map((line) => ({
    type: "paragraph",
    content: line.map(({ text, bold, italic, href, spoiler }) => ({
      type: "text",
      text,
      marks: [
        ...(bold ? [{ type: "bold" }] : []),
        ...(italic ? [{ type: "italic" }] : []),
        ...(spoiler ? [{ type: "spoiler" }] : []),
        ...(href ? [{ type: "link", attrs: { href } }] : []),
      ],
    })),
  })),
});

function bodyOf(editor: Editor): string {
  const lines: Span[][] = [];
  editor.state.doc.forEach((paragraph) => {
    const line: Span[] = [];
    paragraph.forEach((node) => {
      const mark = (name: string) => node.marks.find((m) => m.type.name === name);
      line.push({
        text: node.text ?? "",
        bold: Boolean(mark("bold")),
        italic: Boolean(mark("italic")),
        spoiler: Boolean(mark("spoiler")),
        href: safeHref(mark("link")?.attrs.href ?? "") ?? undefined,
      });
    });
    lines.push(line);
  });
  return formatComment(lines);
}

export function mountEditor(
  element: HTMLElement,
  options: {
    body: string;
    label: string;
    /** Sin permiso para enlazar, lo pegado con enlace entra como texto. */
    canLink: boolean;
    onChange: (body: string) => void;
    /** Devuelve si la tecla ya se atendió (sugerencias de Mención). */
    onKeyDown: (event: KeyboardEvent) => boolean;
    onSend: () => void;
    onLink: () => void;
  },
): Editor {
  const keys = Extension.create({
    name: "comentario",
    addKeyboardShortcuts: () => ({
      "Mod-Enter": () => (options.onSend(), true),
      "Mod-k": () => (options.onLink(), true),
      "Shift-Enter": ({ editor }) => editor.commands.splitBlock(),
    }),
  });
  return new Editor({
    element,
    content: docOf(options.body),
    extensions: [
      Document,
      Paragraph,
      Text,
      Bold,
      Italic,
      Spoiler,
      UndoRedo,
      keys,
      ...(options.canLink
        ? [Link.configure({ openOnClick: false, defaultProtocol: "https", isAllowedUri: (url) => safeHref(url) !== null || !/^[a-z][a-z0-9+.-]*:/i.test(url) })]
        : []),
    ],
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": options.label, "aria-autocomplete": "list" },
      handleKeyDown: (_, event) => options.onKeyDown(event),
      // Los saltos de línea se conservan: de serie, `<br>` se pierde y varias líneas en blanco se juntan.
      transformPastedHTML: (html) => html.replace(/<br[^>]*>/gi, "</p><p>"),
      clipboardTextParser: (text, _, __, { state }) =>
        new Slice(
          Fragment.from(text.split(/\r\n?|\n/).map((line) => state.schema.node("paragraph", null, line ? state.schema.text(line) : undefined))),
          1,
          1,
        ),
    },
    onUpdate: ({ editor }) => options.onChange(bodyOf(editor)),
  });
}

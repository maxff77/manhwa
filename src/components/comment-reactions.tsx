"use client";

import { Button, Popover, Skeleton, ToggleButton, ToggleButtonGroup, toast } from "@heroui/react";
import NextLink from "next/link";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { REACTION_NAMES, REACTIONS, type ReactionSummary, type ReactionType, withMine } from "@/lib/reactions";

const TYPES = Object.keys(REACTIONS) as ReactionType[];

/** Lo propio se marca como la sección activa de la cabecera: filo de acento y peso, no solo color. */
const mineMark = "data-[selected=true]:bg-default data-[selected=true]:font-bold data-[selected=true]:text-foreground data-[selected=true]:shadow-[inset_0_0_0_1px_var(--accent)]";
/** 32 px a la vista y 44 px para el dedo. */
const chip =
  "relative inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-3xl px-2 text-sm font-medium tabular-nums after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']";

/** «1,2 mil»: a partir de ahí el número exacto solo ensancha el botón. */
const short = new Intl.NumberFormat("es", { notation: "compact", maximumFractionDigits: 1 });

const nameOf = (type: ReactionType, count = 0) => REACTION_NAMES[type] + (count ? `, ${count}` : "");

/** `signedIn` null = no se sabe (sin conexión): se ven los conteos y nada invita a pulsar. */
type Access = { signedIn: boolean | null; login: string };

/** Pinta la Reacción al momento y la deshace, con aviso, si el servidor no la guarda. */
function useReact(url: string, { reactions, myReaction }: ReactionSummary, onChange: (summary: ReactionSummary) => void) {
  const busy = useRef(false);
  /** La que se acaba de poner: es la única que salta. */
  const [popped, setPopped] = useState<ReactionType | null>(null);

  async function react(type: ReactionType) {
    if (busy.current) return;
    busy.current = true;
    const before = { reactions, myReaction };
    const next = myReaction === type ? null : type;
    onChange(withMine(before, next));
    setPopped(next);
    const res = await fetch(url, {
      method: next ? "PUT" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: next ? JSON.stringify({ type: next }) : undefined,
    }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as ReactionSummary | null) : null;
    busy.current = false;
    onChange(data ? { reactions: data.reactions, myReaction: data.myReaction } : before);
    if (!data) toast.danger("No se pudo guardar tu Reacción. Recarga la página e inténtalo de nuevo.");
  }
  return { react, popped };
}

/** `key`: cambiar de emoji remonta el nodo y vuelve a saltar. */
function Emoji({ type, popped, className = "" }: { type: ReactionType; popped: boolean; className?: string }) {
  return (
    <span key={String(popped)} aria-hidden="true" className={`leading-none ${popped ? "reaction-pop" : ""} ${className}`}>
      {REACTIONS[type]}
    </span>
  );
}

function HeartOutline() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="size-4">
      <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20Z" />
    </svg>
  );
}

/**
 * Reacciones de un Comentario (#74): el corazón siempre a la vista, las demás solo si alguien
 * las usó y el set entero en el selector. Donde no caben se quedan la propia y las más usadas.
 */
export function CommentReactions({
  url,
  summary,
  canReact,
  signedIn,
  login,
  onChange,
}: Access & {
  url: string;
  summary: ReactionSummary;
  /** Falso en lo oculto: se ven los conteos, no se reacciona. */
  canReact: boolean;
  onChange: (summary: ReactionSummary) => void;
}) {
  const { reactions, myReaction } = summary;
  const { react, popped } = useReact(url, summary, onChange);
  const [picking, setPicking] = useState(false);

  // El orden de pintado es siempre el del set: reaccionar no mueve los botones de sitio.
  const others = TYPES.filter((type) => type !== "LOVE" && reactions[type]);
  const rank = [...others].sort(
    (a, b) => Number(b === myReaction) - Number(a === myReaction) || (reactions[b] ?? 0) - (reactions[a] ?? 0),
  );
  const fit = (type: ReactionType) => ["", "@max-[21rem]:hidden"][rank.indexOf(type)] ?? "@max-[27rem]:hidden";
  const content = (type: ReactionType) => (
    <>
      <Emoji type={type} popped={popped === type} />
      {short.format(reactions[type] ?? 0)}
    </>
  );
  const heart = reactions.LOVE ? content("LOVE") : <HeartOutline />;

  if (!canReact || signedIn === null) {
    const used = TYPES.filter((type) => reactions[type]);
    return used.length > 0 ? (
      <ul aria-label="Reacciones" className="flex items-center gap-1 text-muted">
        {used.map((type) => (
          <li key={type} className={`${chip} ${type === "LOVE" ? "" : fit(type)}`}>
            <span className="sr-only">{REACTION_NAMES[type]}</span>
            {content(type)}
          </li>
        ))}
      </ul>
    ) : null;
  }

  if (!signedIn) {
    return (
      <div role="group" aria-label="Reacciones" className="flex items-center gap-1 text-muted">
        <NextLink
          href={login}
          aria-label={`${nameOf("LOVE", reactions.LOVE)}. Entra para reaccionar`}
          className={`${chip} outline-none transition-transform duration-150 ease-out hover:bg-default hover:text-foreground focus-visible:status-focused active:scale-[0.97] motion-reduce:transition-none`}
        >
          {heart}
        </NextLink>
        {others.map((type) => (
          <span key={type} className={`${chip} ${fit(type)}`}>
            <span className="sr-only">{REACTION_NAMES[type]}</span>
            {content(type)}
          </span>
        ))}
      </div>
    );
  }

  const toggle = (type: ReactionType, className = "") => (
    <ToggleButton
      key={type}
      size="sm"
      aria-label={nameOf(type, reactions[type])}
      isSelected={myReaction === type}
      onChange={() => void react(type)}
      className={`${chip} ${mineMark} ${className}`}
    >
      {type === "LOVE" ? heart : content(type)}
    </ToggleButton>
  );
  return (
    <div role="group" aria-label="Reacciones" className="flex items-center gap-1">
      {toggle("LOVE", reactions.LOVE ? "" : "bg-transparent text-muted")}
      {others.map((type) => toggle(type, fit(type)))}
      <Popover isOpen={picking} onOpenChange={setPicking}>
        <Button isIconOnly size="sm" variant="ghost" aria-label="Más Reacciones" className={`${chip} text-muted focus-visible:status-focused`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20.4 10.5A8.5 8.5 0 1 1 13 3.6M8.5 14.2a4.2 4.2 0 0 0 7 0M9 9.6h.01M14.6 9.6h.01M19 2.5v6M16 5.5h6" />
          </svg>
        </Button>
        <Popover.Content placement="top start">
          <Popover.Dialog aria-label="Elige tu Reacción" className="p-1.5">
            <Picker
              name="Elige tu Reacción"
              summary={summary}
              popped={null}
              className="flex gap-0.5"
              itemClassName="size-11 min-w-11 px-0 bg-transparent"
              emojiClassName="text-2xl transition-transform duration-150 ease-out group-hover:scale-115 motion-reduce:transition-none"
              onPick={(type) => {
                setPicking(false);
                void react(type);
              }}
            />
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </div>
  );
}

/** Las cinco a la vez, una sola elegida: la barra de Hilo y el selector de un Comentario. */
function Picker({
  name,
  summary: { reactions, myReaction },
  popped,
  total,
  className,
  itemClassName,
  emojiClassName,
  onPick,
}: {
  name: string;
  summary: ReactionSummary;
  popped: ReactionType | null;
  /** Con nombre, conteo y su parte de estos votos a la vista. */
  total?: number;
  className: string;
  itemClassName: string;
  emojiClassName: string;
  onPick: (type: ReactionType) => void;
}) {
  return (
    <ToggleButtonGroup
      aria-label={name}
      isDetached
      selectionMode="single"
      className={className}
      selectedKeys={myReaction ? [myReaction] : []}
      // Sin claves se pulsó la que ya estaba: es quitarla.
      onSelectionChange={(keys) => onPick(([...keys][0] ?? myReaction) as ReactionType)}
    >
      {TYPES.map((type) => (
        <ToggleButton key={type} id={type} aria-label={nameOf(type, reactions[type])} className={`group ${mineMark} ${itemClassName}`}>
          <Emoji type={type} popped={popped === type} className={emojiClassName} />
          {total === undefined ? null : <Labels type={type} count={reactions[type]} total={total} />}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

function Labels({ type, count = 0, total }: { type: ReactionType; count?: number; total: number }) {
  return (
    <>
      <span aria-hidden="true" className="reaction-share" style={{ "--share": `${total ? (count / total) * 100 : 0}%` } as CSSProperties} />
      <span className="text-[0.6875rem] max-[359px]:text-[0.625rem] max-[359px]:tracking-tight sm:text-xs">{REACTION_NAMES[type]}</span>
      <span className="text-sm tabular-nums">{short.format(count)}</span>
    </>
  );
}

const row = "grid w-full max-w-md grid-cols-5 gap-1 sm:gap-1.5";
const cell = "relative isolate flex h-auto w-full min-w-0 flex-col items-center gap-1 rounded-3xl bg-default px-0.5 py-2.5";
const face = "text-[1.75rem] transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 motion-reduce:transition-none";

/** Barra de Reacción de Hilo (#76). Sin conexión o con error no se pinta: el Hilo ya avisa. */
export function ThreadReactions({ url, subject, signedIn, login }: Access & { url: string; subject: string }) {
  const [summary, setSummary] = useState<ReactionSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void fetch(url)
      .then(async (res) => (res.ok ? setSummary(await res.json()) : setFailed(true)))
      .catch(() => setFailed(true));
  }, [url]);
  const { react, popped } = useReact(url, summary ?? { reactions: {}, myReaction: null }, setSummary);
  if (failed) return null;
  const total = Object.values(summary?.reactions ?? {}).reduce((sum, count) => sum + count, 0);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg font-semibold tracking-tight">{`¿Qué te pareció ${subject}?`}</p>
      {!summary ? (
        // Las cinco casillas ya puestas: al llegar los conteos, nada de debajo se mueve.
        <div aria-hidden="true" className={row}>
          {TYPES.map((type) => (
            <Skeleton key={type} className="h-23 rounded-3xl" />
          ))}
        </div>
      ) : signedIn ? (
        <Picker
          name="Reacción de Hilo"
          summary={summary}
          popped={popped}
          total={total}
          className={row}
          itemClassName={cell}
          emojiClassName={face}
          onPick={(type) => void react(type)}
        />
      ) : (
        <ul aria-label="Reacción de Hilo" className={row}>
          {TYPES.map((type) => {
            const inside = (
              <>
                <Emoji type={type} popped={false} className={signedIn === false ? face : "text-[1.75rem]"} />
                <Labels type={type} count={summary.reactions[type]} total={total} />
              </>
            );
            return (
              <li key={type}>
                {signedIn === false ? (
                  <NextLink
                    href={login}
                    aria-label={`${nameOf(type, summary.reactions[type])}. Entra para reaccionar`}
                    className={`group font-medium outline-none transition-transform duration-150 ease-out hover:bg-default-hover focus-visible:status-focused active:scale-[0.97] motion-reduce:transition-none ${cell}`}
                  >
                    {inside}
                  </NextLink>
                ) : (
                  <span className={`font-medium ${cell}`}>{inside}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

"use client";

import { Button, Popover, toast } from "@heroui/react";
import { useCallback, useEffect, useState } from "react";

import { timeAgo } from "@/lib/format";

interface Notification {
  id: string;
  type: "REPLY" | "MENTION";
  createdAt: string;
  readAt: string | null;
  url: string;
  actor: { username: string | null } | null;
  excerpt: string;
}

/** Campana de la cabecera (#77): contador de no leídas y panel; no hay página aparte. */
export function NotificationBell() {
  const [items, setItems] = useState<Notification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  const load = useCallback(async (from?: string) => {
    const res = await fetch(`/api/notifications${from ? `?cursor=${from}` : ""}`).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    setFailed(!data);
    if (!data) return;
    setItems((prev) => (from && prev ? [...prev, ...data.items] : data.items));
    setCursor(data.nextCursor);
    setUnread(data.unreadCount);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function go(item: Notification) {
    const res = await fetch(`/api/notifications/${item.id}`, { method: "PATCH", keepalive: true }).catch(() => null);
    // Una escritura que falla se avisa (DESIGN.md); navegar borraría el aviso.
    if (!res?.ok) return toast.danger("No se pudo marcar como leída. Inténtalo de nuevo.");
    setOpen(false);
    if (!item.readAt) setUnread((n) => Math.max(0, n - 1));
    window.location.assign(item.url);
  }

  async function readAll() {
    const res = await fetch("/api/notifications/read-all", { method: "POST" }).catch(() => null);
    if (!res?.ok) return toast.danger("No se pudieron marcar como leídas. Inténtalo de nuevo.");
    await load();
  }

  const now = Date.now();

  return (
    <Popover
      isOpen={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load();
      }}
    >
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        className="relative text-muted after:absolute after:-inset-1.5 after:content-['']"
        aria-label={unread ? `Notificaciones, ${unread} sin leer` : "Notificaciones"}
      >
        <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0" />
        </svg>
        {unread ? (
          // Absoluto: el contador no empuja ni cambia la altura de la barra.
          <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-accent px-1 text-[0.625rem] leading-4 font-semibold text-accent-foreground tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Button>
      <Popover.Content placement="bottom end" className="w-80 max-w-[calc(100vw-1.5rem)]">
        <Popover.Dialog className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto">
          <Popover.Heading>Notificaciones</Popover.Heading>
          {unread ? (
            <Button size="sm" variant="ghost" className="self-start text-muted focus-visible:status-focused" onPress={readAll}>
              Marcar todas como leídas
            </Button>
          ) : null}
          {items?.length ? (
            <ul className="divide-y divide-separator">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => void go(item)}
                    className="flex w-full cursor-pointer flex-col gap-0.5 py-2 text-left text-sm outline-none focus-visible:status-focused"
                  >
                    <span className={item.readAt ? "text-muted" : "font-semibold"}>
                      {item.actor?.username ? `@${item.actor.username}` : "Usuario eliminado"}{" "}
                      {item.type === "REPLY" ? "te respondió" : "te mencionó"}
                      {item.readAt ? null : <span className="sr-only"> (sin leer)</span>}
                    </span>
                    <span className="line-clamp-2 break-words">{item.excerpt}</span>
                    <span className="text-xs text-muted">{timeAgo(new Date(item.createdAt), now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : items ? (
            <p className="text-sm text-muted">No tienes Notificaciones.</p>
          ) : null}
          {failed ? (
            <p role="alert" className="text-sm text-muted">
              No se pudieron cargar las Notificaciones.
            </p>
          ) : cursor ? (
            <Button size="sm" variant="secondary" className="self-center focus-visible:status-focused" onPress={() => void load(cursor)}>
              Ver más
            </Button>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

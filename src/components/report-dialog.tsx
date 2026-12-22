"use client";

import { Button, Form, Label, Modal, Radio, RadioGroup, TextArea, TextField, toast } from "@heroui/react";
import { type FormEvent, useState } from "react";

import type { CommentReportReason } from "@/generated/prisma/enums";

const REASONS: Record<CommentReportReason, string> = { SPAM: "Spam", ABUSE: "Abuso", OTHER: "Otro motivo" };

const ERRORS: Record<string, string> = {
  ALREADY_REPORTED: "Ya reportaste este Comentario.",
  NOTE_TOO_LONG: "La nota pasa de 500 caracteres. Acórtala para enviarla.",
  CANNOT_REPORT_OWN: "No puedes reportar tu propio Comentario.",
};

/** «Reportar» un Comentario ajeno (#79), con su diálogo. */
export function ReportButton({ commentId, className }: { commentId: string; className: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const res = await fetch(`/api/comments/${commentId}/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason, note }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setPending(false);
    if (res?.status === 201) {
      setOpen(false);
      toast.success("Reporte enviado. Un Moderador lo revisará.");
    } else if (res?.status === 429) {
      const minutes = Math.ceil((Number(res.headers.get("Retry-After")) || 60) / 60);
      const when = minutes < 60 ? `${minutes} min` : `${Math.ceil(minutes / 60)} h`;
      setError(`Has enviado demasiados Reportes. Podrás enviar otro en ${when}.`);
    } else if (res?.status === 401) {
      setError("Tu sesión caducó. Vuelve a entrar para reportar.");
    } else if (res?.status === 404) {
      setError("Este Comentario ya no está disponible.");
    } else {
      setError(ERRORS[data?.error] ?? "No se pudo enviar el Reporte. Inténtalo de nuevo.");
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className={className}
        onPress={() => {
          setReason("");
          setNote("");
          setError("");
          setOpen(true);
        }}
      >
        Reportar
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container>
          <Modal.Dialog className="sm:max-w-sm">
            <Modal.CloseTrigger aria-label="Cerrar" />
            <Modal.Header>
              <Modal.Heading>Reportar Comentario</Modal.Heading>
            </Modal.Header>
            <Form onSubmit={submit}>
              <Modal.Body className="flex flex-col gap-4 p-1">
                <RadioGroup name="reason" variant="secondary" value={reason} onChange={setReason}>
                  <Label>Motivo</Label>
                  {Object.entries(REASONS).map(([value, label]) => (
                    <Radio key={value} value={value}>
                      <Radio.Content>
                        <Radio.Control>
                          <Radio.Indicator />
                        </Radio.Control>
                        {label}
                      </Radio.Content>
                    </Radio>
                  ))}
                </RadioGroup>
                <TextField fullWidth name="note" value={note} onChange={setNote}>
                  <Label>Nota (opcional)</Label>
                  <TextArea rows={3} variant="secondary" />
                </TextField>
                {error ? (
                  <p role="alert" className="text-sm text-danger">
                    {error}
                  </p>
                ) : null}
              </Modal.Body>
              <Modal.Footer>
                <Button slot="close" variant="tertiary">
                  Cancelar
                </Button>
                <Button type="submit" isPending={pending} isDisabled={!reason}>
                  Enviar Reporte
                </Button>
              </Modal.Footer>
            </Form>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

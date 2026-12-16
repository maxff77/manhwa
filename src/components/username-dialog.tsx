"use client";

import { Button, Description, Form, InputGroup, Label, Modal, TextField } from "@heroui/react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";

import { authClient } from "@/lib/auth-client";
import { codeOf, mensaje } from "@/lib/auth-messages";

type Check = { value: string; ok: boolean; text: string };

/** Elegir `@username` al primer intento de comentar (#71). Se elige una sola vez. */
export function UsernameDialog({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const [pending, setPending] = useState(false);
  /** La respuesta de un valor anterior no cuenta para lo que hay escrito. */
  const current = check?.value === value ? check : null;

  useEffect(() => {
    if (!value) return;
    const timer = setTimeout(async () => {
      const { data, error } = await authClient.isUsernameAvailable({ username: value });
      if (data) {
        const text = data.available ? `@${value.toLowerCase()} está disponible.` : mensaje("USERNAME_IS_ALREADY_TAKEN");
        setCheck({ value, ok: data.available, text });
      } else {
        // Solo un «disponible» explícito habilita Guardar: un 422 (no válido), un 429 o un fallo de red no.
        setCheck({ value, ok: false, text: mensaje(codeOf(error)) });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [value]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!current?.ok) return;
    setPending(true);
    const { error } = await authClient.updateUser({ username: value });
    setPending(false);
    if (error) return setCheck({ value, ok: false, text: mensaje(codeOf(error)) });
    onOpenChange(false);
    // La barra es un server component: sin refresh seguiría mostrando el nombre.
    router.refresh();
  }

  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container>
        <Modal.Dialog className="sm:max-w-sm">
          <Modal.CloseTrigger aria-label="Cerrar" />
          <Modal.Header>
            <Modal.Heading>Elige tu @username</Modal.Heading>
          </Modal.Header>
          <Form onSubmit={submit}>
            <Modal.Body className="flex flex-col gap-3 p-1">
              <p className="text-sm text-pretty text-muted">Es tu nombre público en Suki. Se elige una sola vez y no se puede cambiar.</p>
              <TextField autoFocus fullWidth name="username" maxLength={20} value={value} onChange={setValue} isInvalid={current?.ok === false}>
                <Label>Nombre de usuario</Label>
                <InputGroup fullWidth variant="secondary">
                  <InputGroup.Prefix>@</InputGroup.Prefix>
                  <InputGroup.Input spellCheck={false} autoCapitalize="none" autoComplete="username" />
                </InputGroup>
                <Description>3–20 caracteres: letras, números y guion bajo.</Description>
              </TextField>
              <p role="status" className={`min-h-5 text-sm ${current?.ok === false ? "text-danger" : "text-muted"}`}>
                {current?.text}
              </p>
            </Modal.Body>
            <Modal.Footer>
              <Button slot="close" variant="secondary">
                Cancelar
              </Button>
              <Button type="submit" isPending={pending} isDisabled={!current?.ok}>
                Guardar
              </Button>
            </Modal.Footer>
          </Form>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

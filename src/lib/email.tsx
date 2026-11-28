import { Body, Button, Container, Head, Heading, Html, Preview, Text, render } from "@react-email/components";
import { Resend } from "resend";

/**
 * Emisor de email inyectable (#26). La app real usa Resend; los tests usan el
 * fake, que guarda los mensajes en memoria para leer el enlace de verificación.
 */
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
}

export type EmailSender = (message: EmailMessage) => Promise<void>;

function Plantilla({ titulo, texto, url }: { titulo: string; texto: string; url: string }) {
  return (
    <Html lang="es">
      <Head />
      <Preview>{titulo}</Preview>
      <Body style={{ backgroundColor: "#f7f7f7", fontFamily: "system-ui, sans-serif" }}>
        <Container style={{ backgroundColor: "#ffffff", padding: "32px", maxWidth: "480px" }}>
          <Heading style={{ fontSize: "20px", color: "#1a1a1a" }}>{titulo}</Heading>
          <Text style={{ fontSize: "15px", color: "#3d3d3d", lineHeight: "24px" }}>{texto}</Text>
          <Button
            href={url}
            style={{
              backgroundColor: "#000000",
              color: "#ffffff",
              padding: "12px 20px",
              borderRadius: "4px",
              fontSize: "15px",
            }}
          >
            {titulo}
          </Button>
          <Text style={{ fontSize: "13px", color: "#6b6b6b" }}>
            El enlace caduca en una hora. Si no pediste esto, ignora este correo.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export async function renderVerificationEmail(url: string): Promise<EmailMessage["html"]> {
  return render(
    <Plantilla
      titulo="Verifica tu email"
      texto="Confirma tu dirección para poder entrar en Manhwa con tu cuenta."
      url={url}
    />,
  );
}

export async function renderResetEmail(url: string): Promise<string> {
  return render(
    <Plantilla
      titulo="Restablece tu contraseña"
      texto="Elige una contraseña nueva para tu cuenta de Manhwa."
      url={url}
    />,
  );
}

/** Mensajes capturados por el emisor falso; solo existe cuando EMAIL_SENDER=fake. */
export const sentEmails: EmailMessage[] = [];

const fakeSender: EmailSender = async (message) => {
  sentEmails.push(message);
};

const resendSender: EmailSender = async (message) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    throw new Error("RESEND_API_KEY y EMAIL_FROM son obligatorias para enviar email");
  }
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({ from, ...message });
  if (error) throw new Error(`Resend: ${error.message}`);
};

/**
 * `EMAIL_SENDER=fake` selecciona el emisor de tests. Sin la variable se usa
 * Resend, que exige sus credenciales: nunca hay envío silencioso a ninguna parte.
 */
export function getEmailSender(): EmailSender {
  return process.env.EMAIL_SENDER === "fake" ? fakeSender : resendSender;
}

import type { Metadata } from "next";
import NextLink from "next/link";

import { CONTACT_EMAIL, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Términos",
  description: "Las reglas para usar Suki: qué se puede publicar y qué puede hacer un Moderador.",
  alternates: { canonical: "/terminos" },
};

// BORRADOR (#104): lo revisa el operador antes de producción. Describe lo que
// hace el código hoy; si cambia la moderación o el acceso sin cuenta, cambia este texto.
export default function TermsPage() {
  return (
    <LegalPage title="Términos">
      <p>Estas son las reglas para usar Suki. Las firma el operador de Suki.</p>

      <h2>Qué es Suki</h2>
      <p>Suki es una plataforma para leer manhwa en español. Puedes leer sin cuenta. Con una cuenta guardas tu Progreso, sigues Series y comentas.</p>

      <h2>Edad mínima</h2>
      <p>Para crear una cuenta tienes que tener al menos 13 años.</p>

      <h2>Qué no puedes publicar</h2>
      <p>En tus Comentarios e Imágenes adjuntas no está permitido:</p>
      <ul>
        <li>Insultos ni mensajes de odio.</li>
        <li>Spam.</li>
        <li>Contenido ilegal.</li>
        <li>Contenido sexual con menores.</li>
        <li>Spoilers en imágenes sin marcarlos como spoiler.</li>
        <li>Cosas ajenas que no tienes derecho a publicar.</li>
      </ul>

      <h2>Moderación</h2>
      <p>Sobre los Comentarios, un Moderador puede:</p>
      <ul>
        <li>Dejar un Comentario oculto: sale de la vista pública, junto con sus Respuestas, y se puede restaurar.</li>
        <li>Dejarlo como Comentario eliminado: se retira de forma permanente. Si estaba a la vista y tiene Respuestas que se ven, en su lugar queda el texto «Comentario eliminado».</li>
        <li>Ponerte un Bloqueo de comentarios: no puedes publicar ni editar Comentarios, y los tuyos se ocultan. Si se quita el bloqueo, esos Comentarios no se restauran solos.</li>
      </ul>

      <h2>De dónde vienen las Series</h2>
      <p>
        Las Series vienen de Fuentes externas y pertenecen a sus titulares. Si tienes los derechos de una obra y quieres que la retiremos, mira cómo pedir la retirada en <NextLink href="/contacto">Contacto</NextLink>.
      </p>

      <h2>El servicio</h2>
      <p>Suki puede fallar, cambiar o cerrar.</p>

      <h2>Cambios en estos términos</h2>
      <p>Estos términos pueden cambiar. La versión vigente es la que está en esta página.</p>

      <h2>Dudas</h2>
      <p>
        Escríbenos a <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}

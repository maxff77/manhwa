import type { Metadata } from "next";

import { CONTACT_EMAIL, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Contacto",
  description: "Cómo escribir a Suki y cómo pedir la retirada de una obra.",
  alternates: { canonical: "/contacto" },
};

export default function ContactPage() {
  const email = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <LegalPage title="Contacto">
      <p>Para dudas, problemas con tu cuenta o avisos sobre Suki, escríbenos a {email}.</p>
      <h2>Retirada de contenido</h2>
      <p>Si tienes los derechos de una obra, o representas a quien los tiene, y quieres que la retiremos, escribe a {email} con:</p>
      <ul>
        <li>El título de la obra y el enlace de cada página de Suki que quieres retirar.</li>
        <li>Tu nombre y tu relación con la obra: autoría, editorial o representación.</li>
        <li>Algo que permita comprobar que puedes pedirlo.</li>
        <li>Una dirección de correo donde responderte.</li>
      </ul>
    </LegalPage>
  );
}

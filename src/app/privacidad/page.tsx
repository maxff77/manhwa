import type { Metadata } from "next";
import NextLink from "next/link";

import { CONTACT_EMAIL, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Privacidad",
  description: "Qué datos guarda Suki y cómo borrar tu cuenta.",
  alternates: { canonical: "/privacidad" },
};

// BORRADOR (#94): lo revisa el operador antes de producción. Describe lo que
// guarda el código hoy; si cambia el esquema o un proveedor, cambia este texto.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacidad">
      <p>Puedes leer en Suki sin cuenta. Esta página explica qué datos guardamos y cómo borrarlos.</p>

      <h2>Qué guardamos</h2>
      <p>Si creas una cuenta:</p>
      <ul>
        <li>Tu email, tu nombre de usuario, tu nombre y tu contraseña cifrada (solo su huella, no la contraseña).</li>
        <li>Si entras con Google o Discord: el nombre, el email, la imagen y las credenciales de acceso que nos entrega ese servicio.</li>
        <li>De cada sesión iniciada: la dirección IP, el navegador y la fecha.</li>
        <li>Tu lectura: Seguimientos, Progreso, Capítulos Leídos, Colecciones y gustos.</li>
        <li>Lo que publicas: Comentarios, Imágenes adjuntas, Reacciones y Reportes.</li>
        <li>Si activas las Alertas o el push de Comentarios: los datos que tu navegador genera para enviarlos a ese dispositivo.</li>
      </ul>
      <p>Con o sin cuenta contamos las lecturas de cada Serie por día, sin guardar quién leyó. Para frenar abusos anotamos tu dirección IP y la hora cuando la app consulta tu sesión o usas las funciones de cuenta, como entrar o registrarte, aunque no tengas cuenta.</p>
      <p>Tu nombre de usuario, tus Comentarios y las Colecciones que compartas son públicos. Una Colección compartida muestra también por qué Capítulo vas en cada Serie. Si entras con Google o Discord, la imagen de ese servicio aparece junto a tus Comentarios.</p>

      <h2>En tu dispositivo</h2>
      <p>Usamos una cookie para mantener tu sesión. En tu navegador se guardan las Descargas, qué Capítulos de esas Series tienes Leídos, tus preferencias, el Progreso pendiente de enviar, tu posición en cada Capítulo, los Capítulos contados hoy como empezados o terminados y el identificador y la caducidad de tu sesión. La posición y los Capítulos contados siguen ahí al cerrar sesión o borrar la cuenta; se quitan borrando los datos del sitio en tu navegador.</p>

      <h2>Estadísticas de visitas</h2>
      <p>Contamos las visitas con Umami, instalado en nuestro propio servidor, sin cookies. Se recoge la página visitada, la página o campaña desde la que llegas, la fecha y la duración de la visita, el idioma, el tamaño de pantalla, el navegador, el tipo de dispositivo y el país y la ciudad aproximados. También contamos cuántas veces se crea una cuenta, se sigue una Serie, se empieza o se termina un Capítulo, se busca, se pide una Descarga y se instala la app, junto con la página donde ocurrió, sin decir quién ni qué se buscó. No enviamos tu nombre, tu email ni tu identificador, y de las direcciones quitamos las claves de los enlaces y el texto de las Búsquedas.</p>
      <p>La clave que distingue a cada visitante cambia cada día: no te reconocemos de un día a otro. Estos datos se conservan 12 meses.</p>

      <h2>Con quién se comparte</h2>
      <p>No vendemos tus datos. Intervienen los proveedores que hacen funcionar el servicio: el envío de correo (Resend), el almacenamiento de Imágenes adjuntas (Cloudflare R2), Google o Discord si entras con ellos, y el servicio push de tu navegador.</p>

      <h2>Cómo borrar tu cuenta</h2>
      <p>
        Entra en <NextLink href="/ajustes">Ajustes</NextLink> y pulsa «Borrar mi cuenta». Se borran tu cuenta, tus sesiones, tus Seguimientos, tu Progreso, tus Capítulos Leídos, tus Colecciones, tus gustos, tus Reacciones y las suscripciones push de tus dispositivos.
      </p>
      <p>Tus Comentarios y sus imágenes se quedan en el Hilo sin tu nombre. Si no quieres que se queden, elimínalos antes de borrar la cuenta. El texto de los Comentarios ocultos o eliminados por un Moderador se conserva. También se conservan, sin tu identificador, los Reportes que enviaste y su nota, y los registros de dirección IP contra abusos.</p>

      <h2>Dudas</h2>
      <p>
        Escríbenos a <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </LegalPage>
  );
}

import type { Metadata } from "next";
import { Reader } from "@/components/reader";

// Shell cliente prerenderizado (v1.md): la ruta no depende de datos del
// servidor para arrancar. El Reader lee slug y externalId de la URL, así el
// mismo HTML vale para cualquier Capítulo y el service worker puede servirlo
// offline desde /~reader (#32).
export const dynamic = "force-static";

type Params = { params: Promise<{ slug: string; externalId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { externalId } = await params;
  return { title: `Capítulo ${externalId}` };
}

export default function ChapterPage() {
  return <Reader />;
}

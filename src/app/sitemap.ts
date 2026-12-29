import type { MetadataRoute } from "next";

import { prisma } from "@/lib/db";
import { SITE_URL } from "@/lib/site";

// Por petición: el build no tiene la base real.
export const dynamic = "force-dynamic";

// ponytail: un solo sitemap; el límite del formato son 50.000 direcciones.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // #44: las Series retiradas no se ofrecen en ninguna vista pública.
  const series = await prisma.series.findMany({ where: { deletedAt: null }, select: { slug: true } });
  const paths = [
    "/",
    "/catalogo",
    "/contacto",
    "/privacidad",
    "/terminos",
    ...series.map((serie) => `/series/${encodeURIComponent(serie.slug)}`),
  ];
  return paths.map((path) => ({ url: new URL(path, SITE_URL).href }));
}

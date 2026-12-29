import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

// Lo que no debe salir en Google lleva `noindex` (next.config.ts), no `disallow`:
// si no se puede rastrear, Google no llega a leer el `noindex`.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: ["/", "/api/covers/"], disallow: "/api/" },
    sitemap: new URL("/sitemap.xml", SITE_URL).href,
  };
}

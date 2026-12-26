import { expect, test } from "@playwright/test";

import { OlympusSourceAdapter } from "../../src/sources/olympus";

import { fixtureTransport } from "./support/olympus-fixtures";

// Olympus pasó a mandar la portada sin dominio (`/img/240/…`): guardada tal cual, el proxy responde 502.
test("una portada relativa se entrega como URL absoluta de Olympus", async () => {
  const body = {
    data: {
      series: {
        current_page: 1,
        last_page: 1,
        data: [{ name: "Goblin Inc", slug: "goblin-inc", cover: "/img/240/a.webp" }],
      },
    },
  };
  const transport = fixtureTransport(new Map([["/api/series?page=1", body]]));

  const { items } = await new OlympusSourceAdapter(transport.http).search("");

  expect(items[0].coverUrl).toBe("https://olympusxyz.com/img/240/a.webp");
});

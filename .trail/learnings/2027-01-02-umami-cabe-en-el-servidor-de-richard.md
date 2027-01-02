---
title: "Umami cabe en el servidor de Suki y las analíticas siguen adelante, en totales y sin reconocer visitantes de un día a otro"
author: Richard
date: 2027-01-02
branch: main
cost: { minutes: 29, tokens: 703435 }
id: l-45d6623c
scope: repo
status: active
replaces: l-175b2dcb
src: agent
---

## Decided
Umami propio con clave de visitante que cambia cada día, lista corta de acciones, borrado a los 12 meses y retorno calculado solo con los Capítulos Leídos de las cuentas. Los datos no salen a terceros. La memoria del servidor ya está medida y Umami cabe; como el servidor es compartido, se propone limitar su memoria a 512 MiB en el compose.
## Tried and ruled out
Plausible: pide otra base (ClickHouse) y recomienda 2 GB de RAM. Servicios externos, grabaciones, registrar todos los clics y seguimiento por persona: descartados.
## Watch out
Umami sin SALT_ROTATION cambia la clave cada mes y un valor mal escrito la deja fija. La medición de Umami fue en arm64, sin tráfico ni datos; el servidor es x86_64. Todavía no hay código.
In the code: SALT_ROTATION=day; cifras en el issue #115, spec en el #114.

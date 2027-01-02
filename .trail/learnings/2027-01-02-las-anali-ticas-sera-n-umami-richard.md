---
title: "Las analíticas serán Umami en nuestro servidor, en totales y sin reconocer visitantes de un día a otro"
author: Richard
date: 2027-01-02
branch: main
cost: { minutes: 7, tokens: 894322 }
id: l-175b2dcb
scope: repo
status: active
src: agent
---

## Decided
Acordado con el usuario el 2027-01-01. Umami propio con clave de visitante que cambia cada día, lista corta de acciones, borrado a los 12 meses y retorno calculado solo con los Capítulos Leídos de las cuentas. Los datos no salen a terceros.
## Tried and ruled out
Plausible: pide otra base (ClickHouse) y recomienda 2 GB de RAM. Servicios externos, grabaciones, registrar todos los clics y seguimiento por persona: descartados.
## Watch out
Umami sin SALT_ROTATION cambia la clave cada mes y un valor mal escrito la deja fija. La memoria del servidor no está medida. Todavía no hay código.
In the code: SALT_ROTATION=day; spec en el issue de GitHub 'Analíticas propias con Umami'.

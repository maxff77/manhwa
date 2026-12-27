# Publicar a mano (#97)

La imagen la construye GitHub al subir una rama `publicar/...`. `HOST`, `DIR` y `SHA`
(el commit publicado) los pone quien publica.

La primera vez: crear `DIR/.env` (permisos 600) con las variables que nombra
`compose.yml`, y añadir `sukis.caddy` al Caddy del servidor (`caddy validate` antes de recargar).
Si la imagen es privada, el servidor necesita antes `docker login ghcr.io`.

```bash
ssh HOST "docker pull ghcr.io/maxff77/manhwa:SHA && docker tag ghcr.io/maxff77/manhwa:SHA suki:prod"
scp deploy/compose.yml HOST:DIR/
ssh HOST 'cd DIR && docker compose run --rm migrate && docker compose up -d'
curl -fsS https://sukis.net/api/health
```

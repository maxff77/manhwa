-- Enlace público de una Colección (#48): identificador opaco, único y nullable.
-- Null = privada. Desactivar lo vacía; reactivar genera otro distinto.
ALTER TABLE "collections" ADD COLUMN "shareId" TEXT;
CREATE UNIQUE INDEX "collections_shareId_key" ON "collections"("shareId");

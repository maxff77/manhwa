-- Borrado lógico de Series (#44): la fusión de duplicados marca en vez de borrar,
-- así Capítulos, Progreso y pertenencia a Colecciones sobreviven.
ALTER TABLE "series" ADD COLUMN "deletedAt" TIMESTAMP(3);

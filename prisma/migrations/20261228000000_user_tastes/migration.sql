ALTER TABLE "users" ADD COLUMN "tastesAt" TIMESTAMP(3),
ADD COLUMN "tasteGenres" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- A las cuentas que ya existían no se les fuerza el paso.
UPDATE "users" SET "tastesAt" = CURRENT_TIMESTAMP;

CREATE TABLE "taste_series" (
    "userId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    CONSTRAINT "taste_series_pkey" PRIMARY KEY ("userId","seriesId")
);
CREATE INDEX "taste_series_seriesId_idx" ON "taste_series"("seriesId");
ALTER TABLE "taste_series" ADD CONSTRAINT "taste_series_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "taste_series" ADD CONSTRAINT "taste_series_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "series_readings" (
    "seriesId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "series_readings_pkey" PRIMARY KEY ("seriesId","day")
);
ALTER TABLE "series_readings" ADD CONSTRAINT "series_readings_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

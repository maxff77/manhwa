ALTER TABLE "comments"
  ADD COLUMN "imageKey" TEXT,
  ADD COLUMN "imageType" TEXT,
  ADD COLUMN "imageBytes" INTEGER,
  ADD COLUMN "imageSpoiler" BOOLEAN NOT NULL DEFAULT false;

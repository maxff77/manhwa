CREATE TABLE "thread_reactions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "chapterId" TEXT,
    "type" "ReactionType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "thread_reactions_pkey" PRIMARY KEY ("id")
);

-- NULLS NOT DISTINCT: la Reacción de la Serie lleva chapterId NULL y también debe ser única.
CREATE UNIQUE INDEX "thread_reactions_userId_seriesId_chapterId_key" ON "thread_reactions"("userId", "seriesId", "chapterId") NULLS NOT DISTINCT;
CREATE INDEX "thread_reactions_seriesId_chapterId_idx" ON "thread_reactions"("seriesId", "chapterId");
CREATE INDEX "thread_reactions_chapterId_idx" ON "thread_reactions"("chapterId");

ALTER TABLE "thread_reactions" ADD CONSTRAINT "thread_reactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "thread_reactions" ADD CONSTRAINT "thread_reactions_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "series"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "thread_reactions" ADD CONSTRAINT "thread_reactions_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "chapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

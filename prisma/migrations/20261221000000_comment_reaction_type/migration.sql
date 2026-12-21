CREATE TYPE "ReactionType" AS ENUM ('LIKE', 'LOVE', 'LAUGH', 'WOW', 'SAD');

ALTER TABLE "comment_reactions" ADD COLUMN "type" "ReactionType" NOT NULL DEFAULT 'LIKE';

-- El total lo mantiene la base: cubre también la cascada al borrar una cuenta.
CREATE FUNCTION comment_reactions_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE "comments" SET "likeCount" = "likeCount" + 1 WHERE "id" = NEW."commentId";
  ELSE
    UPDATE "comments" SET "likeCount" = "likeCount" - 1 WHERE "id" = OLD."commentId";
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER comment_reactions_count AFTER INSERT OR DELETE ON "comment_reactions"
FOR EACH ROW EXECUTE FUNCTION comment_reactions_count();

import { chapterThread, listParticipants, threadNotFound } from "@/lib/comments";

type Params = { params: Promise<{ chapterId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const thread = await chapterThread((await params).chapterId);
  return thread ? listParticipants(thread) : threadNotFound();
}

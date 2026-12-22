import { chapterThread, getThreadReactions, setThreadReaction, threadNotFound } from "@/lib/comments";

type Params = { params: Promise<{ chapterId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const thread = await chapterThread((await params).chapterId);
  return thread ? getThreadReactions(thread) : threadNotFound();
}

export async function PUT(request: Request, { params }: Params) {
  const thread = await chapterThread((await params).chapterId);
  return thread ? setThreadReaction(request, thread) : threadNotFound();
}

export async function DELETE(_request: Request, { params }: Params) {
  const thread = await chapterThread((await params).chapterId);
  return thread ? setThreadReaction(null, thread) : threadNotFound();
}

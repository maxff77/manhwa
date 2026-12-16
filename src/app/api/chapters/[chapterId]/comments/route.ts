import { chapterThread, createComment, listThread, threadNotFound } from "@/lib/comments";

type Params = { params: Promise<{ chapterId: string }> };

export async function GET(request: Request, { params }: Params) {
  const thread = await chapterThread((await params).chapterId);
  return thread ? listThread(request, thread) : threadNotFound();
}

export async function POST(request: Request, { params }: Params) {
  const thread = await chapterThread((await params).chapterId);
  return thread ? createComment(request, thread) : threadNotFound();
}

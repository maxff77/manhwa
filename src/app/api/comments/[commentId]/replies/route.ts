import { createComment, listReplies, replyThread, threadNotFound } from "@/lib/comments";

type Params = { params: Promise<{ commentId: string }> };

export async function GET(request: Request, { params }: Params) {
  return listReplies(request, (await params).commentId);
}

export async function POST(request: Request, { params }: Params) {
  const thread = await replyThread((await params).commentId);
  return thread ? createComment(request, thread) : threadNotFound();
}

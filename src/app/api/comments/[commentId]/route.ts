import { deleteComment, editComment } from "@/lib/comments";

type Params = { params: Promise<{ commentId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  return editComment(request, (await params).commentId);
}

export async function DELETE(_request: Request, { params }: Params) {
  return deleteComment((await params).commentId);
}

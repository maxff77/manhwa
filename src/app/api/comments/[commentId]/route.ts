import { deleteComment } from "@/lib/comments";

type Params = { params: Promise<{ commentId: string }> };

export async function DELETE(_request: Request, { params }: Params) {
  return deleteComment((await params).commentId);
}

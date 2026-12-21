import { setReaction } from "@/lib/comments";

type Params = { params: Promise<{ commentId: string }> };

export async function PUT(request: Request, { params }: Params) {
  return setReaction(request, (await params).commentId);
}

export async function DELETE(_request: Request, { params }: Params) {
  return setReaction(null, (await params).commentId);
}

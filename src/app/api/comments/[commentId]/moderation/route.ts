import { moderateComment } from "@/lib/moderation";

type Params = { params: Promise<{ commentId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  return moderateComment(request, (await params).commentId);
}

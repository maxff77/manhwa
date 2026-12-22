import { reportComment } from "@/lib/comments";

type Params = { params: Promise<{ commentId: string }> };

export async function POST(request: Request, { params }: Params) {
  return reportComment(request, (await params).commentId);
}

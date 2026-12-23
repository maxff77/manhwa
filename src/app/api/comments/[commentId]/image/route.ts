import { serveImage } from "@/lib/comments";

type Params = { params: Promise<{ commentId: string }> };

export async function GET(_request: Request, { params }: Params) {
  return serveImage((await params).commentId);
}

import { blockComments, unblockComments } from "@/lib/moderation";

type Params = { params: Promise<{ userId: string }> };

export async function POST(request: Request, { params }: Params) {
  return blockComments(request, (await params).userId);
}

export async function DELETE(_request: Request, { params }: Params) {
  return unblockComments((await params).userId);
}

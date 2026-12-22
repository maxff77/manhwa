import { closeReport } from "@/lib/moderation";

type Params = { params: Promise<{ reportId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  return closeReport(request, (await params).reportId);
}

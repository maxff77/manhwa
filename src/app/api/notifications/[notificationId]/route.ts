import { markRead } from "@/lib/notifications";

type Params = { params: Promise<{ notificationId: string }> };

export async function PATCH(_request: Request, { params }: Params) {
  return markRead((await params).notificationId);
}

import { listNotifications } from "@/lib/notifications";

export async function GET(request: Request) {
  return listNotifications(request);
}

import { markRead } from "@/lib/notifications";

export async function POST() {
  return markRead();
}

import { listReports } from "@/lib/moderation";

export async function GET(request: Request) {
  return listReports(request);
}

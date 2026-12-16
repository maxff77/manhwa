import { createComment, listThread, seriesThread, threadNotFound } from "@/lib/comments";

// Next exige el mismo nombre de segmento que las rutas hermanas (`[slug]`), pero
// aquí viaja el id de la Serie (docs/specs/comments.md §Endpoints).
type Params = { params: Promise<{ slug: string }> };

export async function GET(request: Request, { params }: Params) {
  const thread = await seriesThread((await params).slug);
  return thread ? listThread(request, thread) : threadNotFound();
}

export async function POST(request: Request, { params }: Params) {
  const thread = await seriesThread((await params).slug);
  return thread ? createComment(request, thread) : threadNotFound();
}

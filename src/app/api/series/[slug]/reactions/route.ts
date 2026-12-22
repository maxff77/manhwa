import { seriesThread, getThreadReactions, setThreadReaction, threadNotFound } from "@/lib/comments";

// Como en `comments/`: el segmento se llama `[slug]`, pero viaja el id de la Serie.
type Params = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Params) {
  const thread = await seriesThread((await params).slug);
  return thread ? getThreadReactions(thread) : threadNotFound();
}

export async function PUT(request: Request, { params }: Params) {
  const thread = await seriesThread((await params).slug);
  return thread ? setThreadReaction(request, thread) : threadNotFound();
}

export async function DELETE(_request: Request, { params }: Params) {
  const thread = await seriesThread((await params).slug);
  return thread ? setThreadReaction(null, thread) : threadNotFound();
}

import { listParticipants, seriesThread, threadNotFound } from "@/lib/comments";

// Como en `comments/`: el segmento se llama `[slug]`, pero viaja el id de la Serie.
type Params = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Params) {
  const thread = await seriesThread((await params).slug);
  return thread ? listParticipants(thread) : threadNotFound();
}

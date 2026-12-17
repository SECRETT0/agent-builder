import path from "node:path";
import { getDb } from "@/lib/db";
import { isLocalRequest } from "@/lib/local-request";
import { exportAgent } from "@/lib/plugin-service";
import { zipFolder } from "@/lib/zip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Download an agent as an Agent Plugins folder, zipped. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isLocalRequest(req.headers)) return new Response("Forbidden", { status: 403 });
  const { id } = await ctx.params;
  try {
    const { dir } = exportAgent(getDb(), id);
    const name = path.basename(dir);
    return new Response(new Uint8Array(zipFolder(dir)), {
      headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}.zip"` },
    });
  } catch (e) {
    return new Response((e as Error).message, { status: 404 });
  }
}

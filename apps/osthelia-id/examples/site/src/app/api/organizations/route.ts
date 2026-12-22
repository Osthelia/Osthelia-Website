import { OstheliaError } from "@osthelia/auth/server";
import { ostheliaServer } from "../../../lib/osthelia";

// Organizations are created by the sites. The signed-in user becomes the owner.
export async function POST(request: Request) {
  const session = await ostheliaServer.getSession(request.headers);
  if (!session) return Response.json({ code: "UNAUTHORIZED" }, { status: 401 });
  const { name, slug } = (await request.json()) as { name: string; slug: string };
  try {
    return Response.json(await ostheliaServer.organizations.create({ name, slug, owner_user_id: session.user.id }), { status: 201 });
  } catch (error) {
    if (error instanceof OstheliaError) return Response.json({ code: error.code }, { status: error.status });
    throw error;
  }
}

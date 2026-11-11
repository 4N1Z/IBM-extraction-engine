import { NextResponse, type NextRequest } from "next/server";

// Optional password for the hosted demo. Set DEMO_PASSWORD (and DEMO_USER,
// default "revaik") on the web service; leave it unset for local dev.
// It also covers /api, which is the only public way to reach the engine.
export function middleware(req: NextRequest) {
  const password = process.env.DEMO_PASSWORD;
  if (!password) return NextResponse.next();
  const user = process.env.DEMO_USER || "revaik";
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const [u, ...rest] = atob(header.slice(6)).split(":");
    if (u === user && rest.join(":") === password) return NextResponse.next();
  }
  return new NextResponse("Sign in to see the Revaik demo.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Revaik demo", charset="UTF-8"' },
  });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png).*)"] };

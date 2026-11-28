import { NextResponse, type NextRequest } from "next/server";

/**
 * A fast first line, not the security boundary: visitors without a session
 * cookie are sent to sign in before a page even starts rendering. Whether a
 * cookie is valid, and what its owner may do, is decided on the server in
 * src/server/session.ts, inside every page read and every server action.
 *
 * Also renews the cookie's expiry while someone is active, matching the
 * sliding expiry of the session itself.
 */
const COOKIE = "ledgerly_session";
const PUBLIC = ["/login", "/signup", "/invite/"];
const THIRTY_DAYS = 30 * 24 * 60 * 60;

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(COOKIE)?.value;
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(p));

  if (!token && !isPublic) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  const response = NextResponse.next();
  if (token) {
    response.cookies.set(COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: THIRTY_DAYS,
    });
  }
  return response;
}

export const config = {
  // Everything except Next's own assets and files in public/ (anything with a dot).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};

import { handle } from "../server/index";

// One Vercel Function serves the whole API (keeps well within plan function limits).
export const config = { maxDuration: 30 };

const run = (req: Request) => handle(req);
export const GET = run;
export const POST = run;
export const PUT = run;
export const PATCH = run;
export const DELETE = run;

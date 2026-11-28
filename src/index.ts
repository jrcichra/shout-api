import { handle, type Env } from "./handler";

export default {
  async fetch(req: Request, env: Env) {
    try {
      return await handle(req, env);
    } catch (e) {
      // KV's free tier caps writes per day; say so instead of a bare 500
      const limit = /limit|429/i.test(String(e));
      return Response.json(
        { error: limit ? "daily storage limit reached, try again after 00:00 UTC" : "Internal error" },
        { status: limit ? 503 : 500 },
      );
    }
  },
};

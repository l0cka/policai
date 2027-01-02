/* The parts of the Cloudflare bindings this Worker uses (wrangler.jsonc). */

export type Browser = {
  quickAction(action: 'content', options: Record<string, unknown>): Promise<Response>;
};

export type Ai = {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
};

export type Bucket = {
  put(key: string, value: ArrayBuffer): Promise<unknown>;
  list(options: { prefix: string }): Promise<{ objects: { key: string }[] }>;
  delete(keys: string[]): Promise<void>;
};

export type Env = {
  HYPERDRIVE: { connectionString: string };
  AI: Ai;
  BROWSER: Browser;
  BACKUPS: Bucket;
  SELF: { fetch(url: string, init?: RequestInit): Promise<Response> };
};

import { DynamicWorkerExecutor } from "@cloudflare/codemode";

export default {
  async fetch(req, env) {
    const { id, code, providers } = await req.json();

    const callHost = (provider, fn) => async (...args) => {
      const res = await env.HOST.fetch("http://host/", {
        method: "POST",
        body: JSON.stringify({ id, provider, fn, args }),
      });
      const out = await res.json();
      if (out.error) throw new Error(out.error);
      return out.result;
    };

    const resolved = providers.map((p) => ({
      name: p.name,
      fns: Object.fromEntries(p.fns.map((fn) => [fn, callHost(p.name, fn)])),
    }));

    const result = await new DynamicWorkerExecutor({ loader: env.LOADER }).execute(code, resolved);
    return Response.json(result);
  },
};

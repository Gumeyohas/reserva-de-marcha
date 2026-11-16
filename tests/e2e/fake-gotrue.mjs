// Servidor de Auth falso (imita o Supabase GoTrue) só para o teste de ponta a ponta do reset de senha.
import http from "node:http";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
export function jwt(email, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "00000000-0000-4000-8000-0000000000aa", email, aud: "authenticated", role: "authenticated", exp: now + 3600, iat: now, session_id: "s1", user_metadata: { name: "Teste" }, ...extra })}.assinatura`;
}

export function startFake(port, email) {
  const state = { recover: [], senhas: [], tokens: new Set() };
  const user = { id: "00000000-0000-4000-8000-0000000000aa", aud: "authenticated", role: "authenticated", email, user_metadata: { name: "Teste" }, app_metadata: { provider: "email" }, created_at: new Date().toISOString() };
  const sessao = () => {
    const access_token = jwt(email);
    state.tokens.add(access_token);
    return { access_token, refresh_token: "r" + Date.now(), token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user };
  };
  const server = http.createServer(async (req, res) => {
    const cors = {
      "access-control-allow-origin": req.headers.origin ?? "*",
      "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
      "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
      "content-type": "application/json",
    };
    if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
    let body = "";
    for await (const c of req) body += c;
    const url = new URL(req.url, `http://localhost:${port}`);
    const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    const autenticado = state.tokens.has(token);
    const send = (code, obj) => res.writeHead(code, cors).end(obj === undefined ? "" : JSON.stringify(obj));
    const p = url.pathname.replace(/^\/auth\/v1/, "");
    if (p === "/recover" && req.method === "POST") {
      state.recover.push({ query: Object.fromEntries(url.searchParams), body: JSON.parse(body || "{}") });
      return send(200, {});
    }
    if (p === "/user" && req.method === "GET") return autenticado ? send(200, user) : send(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    if (p === "/user" && req.method === "PUT") {
      if (!autenticado) return send(401, { msg: "invalid JWT" });
      state.senhas.push(JSON.parse(body).password);
      return send(200, user);
    }
    if (p === "/token") return send(200, sessao());
    if (p === "/logout") return send(204);
    if (p === "/.well-known/jwks.json") return send(200, { keys: [] });
    return send(404, { msg: "não implementado no teste: " + p });
  });
  server.listen(port);
  return { state, server, novoToken: () => sessao() };
}

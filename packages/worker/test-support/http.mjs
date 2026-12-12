import assert from "node:assert/strict";

export async function read(response, status = 200) {
  const body = await response.json();
  assert.equal(response.status, status, body.error);
  return body;
}

export function createClient(url, send) {
  const request = (path, { method = "GET", cookie, json, headers = {}, origin = url.origin, base = url.origin, body } = {}) =>
    send(path, new URL(base), {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(!["GET", "HEAD"].includes(method) ? { Origin: origin, "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: json === undefined ? body : JSON.stringify(json),
    });

  async function signIn(persona) {
    const response = await request("/api/dev/session", { method: "POST", json: { persona } });
    const identity = await read(response);
    const setCookie = response.headers.get("set-cookie");
    assert.ok(setCookie);
    return { cookie: setCookie.split(";")[0], identity, setCookie };
  }

  return { request, signIn, url };
}

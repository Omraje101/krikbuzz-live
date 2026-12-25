/** Calls our API. Returns the answer, or throws an Error whose message can be shown to the user. */
async function request(method, path, body, token) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Check your internet connection and try again");
  }
  const data = await res.json().catch(() => ({})); // a proxy error page is not JSON
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong. Try again'), { status: res.status });
  return data;
}
export const get = (path, token) => request('GET', path, undefined, token);
export const post = (path, body, token) => request('POST', path, body, token);

/** POST JSON to our API. Returns the answer, or throws an Error whose message can be shown to the user. */
export async function post(path, body, token) {
  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Check your internet connection and try again");
  }
  const data = await res.json().catch(() => ({})); // a proxy error page is not JSON
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Something went wrong. Try again'), { status: res.status });
  return data;
}

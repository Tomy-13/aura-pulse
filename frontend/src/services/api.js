export async function api(path, params = {}, signal, options = {}) {
  const url = new URL("/api/v1/" + path, location.origin);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "")
      url.searchParams.set(key, value);
  }
  const response = await fetch(url, { ...options, signal });
  const body = await response.json();
  if (!response.ok && body.meta?.status !== "unavailable")
    throw Error(body.error?.message || "Consulta interrumpida");
  return body;
}

export function latestRequest() {
  let active;
  function cancel() {
    active?.abort();
    active = undefined;
  }
  async function run(load, accept, reject) {
    cancel();
    const current = new AbortController();
    active = current;
    try {
      const result = await load(current.signal);
      if (active === current) accept(result);
    } catch (error) {
      if (active === current) reject(error);
    }
  }
  return { run, cancel };
}

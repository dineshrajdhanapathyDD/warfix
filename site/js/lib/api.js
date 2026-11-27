const FILES = ["review", "bps", "findings", "scorecards", "architecture"];

export async function loadData(bust = false) {
  const q = bust ? `?t=${Date.now()}` : "";
  const entries = await Promise.all(
    FILES.map(async (name) => {
      const res = await fetch(`data/${name}.json${q}`);
      if (!res.ok) throw new Error(`Could not load data/${name}.json (HTTP ${res.status})`);
      return [name, await res.json()];
    })
  );
  return Object.fromEntries(entries);
}

export async function loadConfig() {
  const res = await fetch("config.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`Could not load config.json (HTTP ${res.status})`);
  return res.json();
}

/** Call the live API. Throws an Error with a readable message on failure. Only the stated path and method are used. */
export async function callLive(config, path, { method = "GET", body, timeoutMs = 25000 } = {}) {
  if (!config.liveApiUrl) throw new Error("The live API is not configured for this deployment.");
  const base = config.liveApiUrl.replace(/\/$/, "");
  let res;
  try {
    res = await fetch(base + path, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new Error(e.name === "TimeoutError" ? "The request timed out." : "Could not reach the live API.");
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const msg = res.status === 429 ? "Too many requests. Wait a few seconds and try again." : (json && json.error) || `Request failed (HTTP ${res.status}).`;
    throw new Error(msg);
  }
  return json;
}

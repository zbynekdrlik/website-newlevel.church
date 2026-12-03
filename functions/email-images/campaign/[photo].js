const DEFAULT_SUPABASE_URL = "https://kbpuhcuiljbwgxgiauku.supabase.co";
const CACHE_CONTROL = "private, no-store";

function response(status, headers = {}) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": CACHE_CONTROL, ...headers },
  });
}

// Supabase validates the signature and object path. Check expiry here too,
// since the Storage CDN can serve a previously cached signed URL.
function hasFutureExpiry(token) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    return Number.isSafeInteger(exp) && exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export async function onRequest({ request, params, env }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return response(405, { Allow: "GET, HEAD" });
  }
  const { photo } = params;
  const token = new URL(request.url).searchParams.get("token");
  if (
    !/^[0-9a-f-]{36}\.jpg$/i.test(photo) || !token || !hasFutureExpiry(token)
  ) {
    return response(404);
  }

  const url = new URL(
    `/storage/v1/object/sign/email-campaign-images/campaign/${photo}`,
    env.SUPABASE_URL || DEFAULT_SUPABASE_URL,
  );
  url.searchParams.set("token", token);
  try {
    const upstream = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    if (
      upstream.status !== 200 ||
      upstream.headers.get("Content-Type")?.split(";")[0] !== "image/jpeg"
    ) {
      await upstream.body?.cancel();
      return response(
        upstream.status >= 400 && upstream.status < 500 ? 404 : 502,
      );
    }
    const headers = {
      "Cache-Control": CACHE_CONTROL,
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
    };
    if (request.method === "HEAD") {
      await upstream.body?.cancel();
      return response(200, headers);
    }
    return new Response(upstream.body, { headers });
  } catch {
    return response(502);
  }
}

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  createEmailImageUrl,
  renderPartyEmailHtml,
} from "../supabase/functions/_shared/email.ts";
import { onRequest } from "../functions/email-images/campaign/[photo].js";

const origin = "https://storage.example.test";
const photo = "65b86653-e99f-40f3-abfe-40c9963ff5e7.jpg";
const signedPath = "/object/sign/email-campaign-images/campaign/" + photo;
const pageUrl = "https://www.newlevel.church/email-images/campaign/" + photo;

function tokenWithExpiry(exp: number) {
  return `header.${btoa(JSON.stringify({ exp })).replace(/=+$/, "")}.signature`;
}

function check(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

function requestPhoto(url: string, method = "GET") {
  return onRequest({
    request: new Request(url, { method }),
    params: { photo },
    env: { SUPABASE_URL: origin },
  });
}

Deno.test("renders the signed photo on the church domain and streams its JPEG through Pages", async () => {
  const token = tokenWithExpiry(Math.floor(Date.now() / 1000) + 3600);
  const admin = createClient(origin, "test-key", {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => {
        check(
          String(input) === origin + "/storage/v1" + signedPath,
          "Wrong signing path",
        );
        check(
          JSON.parse(String((init as RequestInit).body)).expiresIn ===
            7 * 86400,
          "Expected a seven-day link",
        );
        return Promise.resolve(
          Response.json({ signedURL: signedPath + "?token=" + token }),
        );
      },
    },
  });
  const imageUrl = await createEmailImageUrl(admin, "campaign/" + photo);
  if (imageUrl !== pageUrl + "?token=" + token) {
    throw new Error("Wrong email link");
  }
  check(
    renderPartyEmailHtml("Test", "Test", { imageUrl }).includes(
      `src="${imageUrl}"`,
    ),
    "Missing email image",
  );

  const originalFetch = globalThis.fetch;
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  globalThis.fetch = (input, init) => {
    check(
      String(input) === origin + "/storage/v1" + signedPath + "?token=" + token,
      "Wrong Storage URL",
    );
    check(
      (init as RequestInit).redirect === "manual",
      "Redirects should not be followed",
    );
    return Promise.resolve(
      new Response(jpeg, { headers: { "Content-Type": "image/jpeg" } }),
    );
  };
  try {
    const get = await requestPhoto(imageUrl);
    check(
      get.status === 200 && get.headers.get("Content-Type") === "image/jpeg",
      "Expected a JPEG",
    );
    check(
      get.headers.get("Cache-Control") === "private, no-store",
      "Signed responses must not be cached",
    );
    check(
      String(new Uint8Array(await get.arrayBuffer())) === String(jpeg),
      "Image bytes changed",
    );
    const head = await requestPhoto(imageUrl, "HEAD");
    check(head.status === 200 && head.body === null, "Expected headers only");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("rejects expired links locally and respects Storage access decisions", async () => {
  const originalFetch = globalThis.fetch;
  let reads = 0;
  globalThis.fetch = () => {
    reads++;
    return Promise.resolve(new Response(null, { status: 403 }));
  };
  try {
    for (
      const token of [
        "",
        "invalid",
        tokenWithExpiry(Math.floor(Date.now() / 1000) - 1),
      ]
    ) {
      check(
        (await requestPhoto(pageUrl + "?token=" + token)).status === 404,
        "Invalid link accepted",
      );
    }
    check(reads === 0, "Expired or malformed links reached Storage");
    const token = tokenWithExpiry(Math.floor(Date.now() / 1000) + 60);
    check(
      (await requestPhoto(pageUrl + "?token=" + token)).status === 404,
      "Storage denial ignored",
    );
    check(reads === 1, "Expected one Storage request");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

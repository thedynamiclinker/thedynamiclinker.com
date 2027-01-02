import {strokeFeed} from "./stroke-feed.mjs";
import {tubeDownload} from "./ancestral/tubes.mjs";
import {explore} from './ancestral/explorer.mjs';
import {sender} from './ancestral/identity.mjs';
import {invitation, appLinks} from './ancestral/invitations.mjs';
import {weather as cityWeather} from './ancestral/weather.mjs';
import {airReturn} from './ancestral/air.mjs';
import {whatFiles} from "./ancestral/what-files.mjs";
import {porch, AncestralPorch as Porch} from "./ancestral/porch.mjs";
// The family organizer registered this public fingerprint. Never put a
// bearer key, phone number or invitation code into this file.
const organizerFingerprint = "e482db7d49322bc204972267f05b24326d93e4f97009d6cbbff41f83381618c5";
// Keep the room and the public request handler on the same server settings.
// Family notifications use the internal mailbox service for push delivery.
function porchConfig(env) {
  return {
    ANCESTRAL_PORCH: env.ANCESTRAL_PORCH,
    WHAT_MEDIA: env.WHAT_MEDIA,
    ANCESTRAL_STRIPE_KEY: env.ANCESTRAL_STRIPE_KEY,
    SIGN_IN_EMAIL: env.SIGN_IN_EMAIL,
    RESEND_API_KEY: env.RESEND_API_KEY,
    ANCESTRAL_EMAIL_FROM: env.ANCESTRAL_EMAIL_FROM,
    TWILIO_ACCOUNT_SID: env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: env.TWILIO_AUTH_TOKEN,
    ANCESTRAL_SMS_FROM: env.ANCESTRAL_SMS_FROM,
    ANCESTRAL_OWNER_SHA256: env.ANCESTRAL_OWNER_SHA256 || organizerFingerprint,
    ANCESTRAL_OWNER_EMAIL: env.ANCESTRAL_OWNER_EMAIL,
    ANCESTRAL_OWNER_PHONE: env.ANCESTRAL_OWNER_PHONE,
    ANCESTRAL_TOP_SUBSCRIPTIONS: env.ANCESTRAL_TOP_SUBSCRIPTIONS,
  };
}
export class AncestralPorch extends Porch {
  constructor(ctx, env) {
    super(ctx, porchConfig(env));
  }
}
import {bookRequest} from "./books.mjs";
import {familyRelease} from "./ios-family.mjs";

export {TouchRisRooms} from "./touchris/rooms.mjs";

const home = "thedynamiclinker.com";

const orgs = new Map([
  ["we", "the-book-of-we.org"],
  ["ew", "the-book-of-we.org"],
  ["us", "the-book-of-us.org"],
  ["su", "the-book-of-us.org"],
  ["ed", "new-human-school.org"],
  ["school", "new-human-school.org"],
  ["de", "new-human-shell.org"],
  ["shell", "new-human-shell.org"],
]);

const gateways = new Map([
  ["nhs", "/new/"],
  ["new", "/new/"],
  ["old", "/old/"],
]);

// The native updater rejects redirects. Serve the archives from the exact
// website commit that supplied coo-release.json, even during a rapid rollout.
const ancestralArchives = new Map([
  ["/yhwh/ios/LuTube-unsigned.ipa", "application/octet-stream"],
  ["/yhwh/ios/Wobot-unsigned.ipa", "application/octet-stream"],
  ["/yhwh/ios/Ancestral-unsigned.ipa", "application/octet-stream"],
  ["/yhwh/ios/Ancestral-Xcode.zip", "application/zip"],
]);

async function ancestralDownload(request, assets, path) {
  const {method} = request;
  const headers = new Headers({"Cache-Control": "no-store", "X-Robots-Tag": "noindex"});
  if (method !== "GET" && method !== "HEAD") {
    headers.set("Allow", "GET, HEAD");
    return new Response(null, {status: 405, headers});
  }
  const unavailable = () => new Response(null, {status: 503, headers});
  try {
    const stamp = await assets.fetch(new Request(new URL("/root-source.json", request.url)));
    if (!stamp.ok) return unavailable();
    const {commit} = await stamp.json();
    if (typeof commit !== "string" || !/^[a-f0-9]{40}$/.test(commit)) return unavailable();

    // Never forward the caller's cookies, query string or credentials to GitHub.
    const upstream = new Headers({"Accept-Encoding": "identity"});
    const range = request.headers.get("Range");
    if (range && /^bytes=(?:\d+-\d*|-\d+)$/.test(range) && !request.headers.has("If-Range"))
      upstream.set("Range", range);
    const url = "https://raw.githubusercontent.com/thedynamiclinker/thedynamiclinker.com/" + commit + "/site" + path;
    const file = await fetch(url, {method, redirect: "manual", headers: upstream});
    if (![200, 206, 416].includes(file.status)) return unavailable();
    headers.set("Content-Type", ancestralArchives.get(path));
    headers.set("Content-Disposition", 'attachment; filename="' + path.split("/").pop() + '"');
    for (const key of ["Content-Length", "Content-Range", "Accept-Ranges", "ETag"]) {
      if (file.headers.has(key)) headers.set(key, file.headers.get(key));
    }
    return new Response(method === "HEAD" || file.status === 416 ? null : file.body, {status: file.status, headers});
  } catch {
    return unavailable();
  }
}

const rangedVideos = new Set([
  "/img/astounding.mp4", "/img/yhwh-and-el.mp4",
  "/ancestral/tubes/v1/chandelier-reanimated.mp4",
  "/ancestral/tubes/v1/take-me-to-church-reanimated.mp4"
]);

async function videoResponse(request, asset) {
  const headers = new Headers(asset.headers);
  headers.set("Accept-Ranges", "bytes");
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get("Range") ?? "");
  const ifRange = request.headers.get("If-Range");
  const matchesValidator = !ifRange || (ifRange.startsWith('"') && ifRange === headers.get("ETag"));
  if (request.method !== "GET" || !range || (!range[1] && !range[2]) || !matchesValidator) {
    return new Response(asset.body, { headers });
  }

  const bytes = await asset.arrayBuffer();
  const size = bytes.byteLength;
  const [, first, last] = range;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  headers.delete("Content-Encoding");

  if (start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }

  const length = end - start + 1;
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(length));
  return new Response(new Uint8Array(bytes, start, length), { status: 206, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname === "ancestral.run") return explore(request,env.ASSETS);
    if (url.hostname === home) {
      // Easy to read over the phone. Keep the app's own origin and session.
      if ((url.pathname === "/dad" || url.pathname === "/dad/") &&
          (request.method === "GET" || request.method === "HEAD")) {
        return Response.redirect("https://stroke.thedynamiclinker.com/live/", 302);
      }
      if (url.pathname === "/api/go-stroke-yourself/feed") return strokeFeed(request);
      if (/^\/ancestral\/tubes\/v(?:[2-9]|[1-9]\d+)\//.test(url.pathname))
        return tubeDownload(request, env.ASSETS, url.pathname);
      if (ancestralArchives.has(url.pathname)) return ancestralDownload(request, env.ASSETS, url.pathname);
      // The Android catalog owns /yhwh/android/mobile/* on a separate Worker.
      // Configuration check only. No contact lookup, test messages, provider
      // credentials or device information are involved in this endpoint.
      if (url.pathname === "/ancestral/verify/delivery.json") {
        const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex"};
        if (request.method !== "GET") return new Response(null, {status:405, headers:{...headers,Allow:"GET"}});
        const config = porchConfig(env);
        const delivery = channel => {
          if (channel === "email" && env.SIGN_IN_EMAIL && !(env.RESEND_API_KEY && env.ANCESTRAL_EMAIL_FROM))
            return "cloudflare";
          if (channel === "sms" && !sender(config,channel) && env.ANCESTRAL_PORCH) return "android";
          return sender(config,channel) ? "automatic" : "unavailable";
        };
        return Response.json({email:delivery("email"),sms:delivery("sms")}, {headers});
      }
      const invite = invitation(request, url);
      if (invite) return invite;
      // Keep the installed game, invitation fragments and saved browser world on one origin.
      if ((request.method === "GET" || request.method === "HEAD") &&
          ["/ancestral", "/ancestral/"].includes(url.pathname.toLowerCase())) {
        url.pathname = "/yhwh/ios/ancestral/";
        return new Response(null, { status: 302, headers: {
          Location: url.href, "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow"
        } });
      }
      if (url.pathname === "/yhwh/ios/ancestral/api/air-return" && request.method === "GET") return airReturn();
      if (/^\/yhwh\/ios\/ancestral\/api\/weather\/[a-z]+$/.test(url.pathname)) return cityWeather(request);
      // The family service owns the private contact assignments. Only the
      // requesting installation can enter after an out-of-band confirmation.
      // Messages, ABC House, table invitations and foosball fallback use
      // authenticated POSTs here. Route the original Upgrade request as well
      // so live positions and table frames stay on the same player's socket.
      // Wrapping a 101 response below would detach that socket.
      if (url.pathname.startsWith("/yhwh/ios/ancestral/api/what-files/")) {
        return whatFiles(request, env);
      }
      if (url.pathname === "/yhwh/ios/ancestral/api/together") {
        return porch(request, porchConfig(env));
      }
      if (url.pathname.startsWith("/yhwh/ios/family/")) {
        return familyRelease(request, env.FAMILY_IOS);
      }
      if (url.pathname === "/.well-known/assetlinks.json") {
        return appLinks(request, env);
      }
      if (url.pathname === "/yhwh/ios/touchris-2/api/room") {
        return env.TOUCHRIS_ROOMS.getByName("rooms").fetch(request);
      }
      if (url.pathname.startsWith("/api/books/")) return bookRequest(request);
      const asset = await env.ASSETS.fetch(request);
      if (/^\/yhwh\/ios\/ancestral\/(?:index\.html)?$/.test(url.pathname) && asset.ok) {
        const game = new Response(asset.body, asset);
        game.headers.set("X-Robots-Tag", "noindex, nofollow");
        return game;
      }
      if (url.pathname === "/ancestral/about/" && asset.ok) {
        const info = new Response(asset.body, asset);
        info.headers.set("Cache-Control", "no-cache");
        return info;
      }
      if (rangedVideos.has(url.pathname) && asset.status === 200) {
        return videoResponse(request, asset);
      }
      return asset.status === 404 ? fetch(request) : asset;
    }
    if (!url.hostname.endsWith("." + home)) {
      return new Response("Not found", { status: 404 });
    }
    const label = url.hostname.slice(0, -home.length - 1);
    const org = orgs.get(label);
    if (org) {
      url.protocol = "https:";
      url.hostname = org;
      url.port = "";
      return Response.redirect(url, 308);
    }
    const gateway = gateways.get(label);
    if (!gateway) return new Response("Not found", { status: 404 });
    if (url.pathname === "/") url.pathname = gateway;
    return env.ASSETS.fetch(new Request(url, request));
  },
};

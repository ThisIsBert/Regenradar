import { bbox, width, height } from "./grid.mjs";

const STEP = 300_000;
const LIFETIME = 90 * 60;
const LAYER = "dwd:Radar_rv_product_1x1km_ger";
const key = time => "hd-v1/" + time;
const noStore = { "Cache-Control": "no-store" };

function mapUrl(time) {
  const params = new URLSearchParams({
    SERVICE: "WMS", VERSION: "1.1.1", REQUEST: "GetMap", LAYERS: LAYER,
    STYLES: "", FORMAT: "image/png", TRANSPARENT: "true", SRS: "EPSG:3857",
    BBOX: bbox.join(","), WIDTH: String(width), HEIGHT: String(height),
    TIME: new Date(time).toISOString().replace(".000Z", "Z")
  });
  return "https://maps.dwd.de/geoserver/wms?" + params;
}

// A WMS exception can arrive with status 200. Reject non-images, truncated
// responses and incorrect dimensions. A fully transparent dry map is valid.
function isMap(buffer) {
  if (buffer.byteLength < 57 || buffer.byteLength > 3_000_000) return false;
  const bytes = new DataView(buffer);
  return bytes.getUint32(0) === 0x89504e47 && bytes.getUint32(4) === 0x0d0a1a0a &&
    bytes.getUint32(12) === 0x49484452 && bytes.getUint32(16) === width &&
    bytes.getUint32(20) === height && bytes.getUint32(buffer.byteLength - 8) === 0x49454e44;
}

export async function refresh(radar, now, fetchMap = fetch) {
  // The app first requests 14:20 at 14:25. Prepare it at 14:24 so KV
  // can propagate it, then check for a missed observation at 14:26.
  const early = now % STEP >= STEP - 60_000;
  const slot = Math.floor(now / STEP) * STEP - (early ? 0 : STEP);
  for (const time of [slot, slot - STEP]) {
    if (!early && await radar.get(key(time), "arrayBuffer")) return;
    const response = await fetchMap(mapUrl(time), { signal: AbortSignal.timeout(55000) });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png")) {
      await response.body?.cancel();
      throw new Error("No radar PNG from DWD (" + response.status + ")");
    }
    // RV also contains forecasts. Never archive a valid time later than
    // the DWD reference run as an observation.
    const reference = response.headers.get("warning")?.match(/REFERENCE_TIME=\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)/);
    const run = reference ? Date.parse(reference[1] + "T" + reference[2] + "Z") : NaN;
    if (!Number.isFinite(run) || run < time) {
      await response.body?.cancel();
      if (!Number.isFinite(run)) throw new Error("DWD reference time missing");
      if (early) return; // The second trigger will retry this exact time.
      continue;
    }
    const png = await response.arrayBuffer();
    if (!isMap(png)) throw new Error("Invalid DWD image");
    await radar.put(key(time), png, { expirationTtl: LIFETIME });
    return;
  }
  throw new Error("DWD reference run too old");
}

// Public requests only read known time slots. No URL, map parameters or
// scheduled refresh can be supplied by a visitor.
export async function serve(request, radar, now) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", ...noStore } });
  }
  const match = new URL(request.url).pathname.match(/^\/radar\/(\d{13})\.png$/);
  const time = match && Number(match[1]);
  if (!time || time % STEP || time > now - STEP || now - time > LIFETIME * 1000) {
    return new Response(null, { status: 404, headers: noStore });
  }
  const png = await radar.get(key(time), "arrayBuffer");
  if (!png) return new Response(null, { status: 404, headers: noStore });
  return new Response(request.method === "HEAD" ? null : png, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=300",
      "X-Radar-Time": new Date(time).toISOString(),
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export default {
  async scheduled(event, env) {
    await refresh(env.RADAR, event.scheduledTime);
  },
  async fetch(request, env) {
    return serve(request, env.RADAR, Date.now());
  }
};

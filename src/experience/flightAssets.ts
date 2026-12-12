const root = import.meta.env.BASE_URL;
export const rigFiles = [root + "models/cinematic/payload-cinematic.glb", root + "models/cinematic/balloon-latex.glb"];

/** Build one request plan for a visit, including orientation changes. */
export function flightAssets(width: number, maximum: number) {
  const variant = width < 1550 || maximum <= 4096 ? "-2048" : "";
  const textures = root + "textures/cinematic/";
  return {
    rig: rigFiles,
    lighting: textures + "qwantani_noon_puresky_1k.hdr",
    maps: [
      textures + "nasa-bmng-june-4096.webp",
      textures + "nasa-clouds-2048.webp",
      textures + "regional-earth" + variant + ".webp",
    ],
    detail: textures + "landsat-detail" + variant + ".webp",
  };
}
export type FlightAssets = ReturnType<typeof flightAssets>;

let assets: FlightAssets | null | undefined;

/** Start the binary and image transfers alongside the dynamic imports.
 * Match Three's fetch and TextureLoader CORS modes so the requests coalesce. */
export function prepareFlight() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  if (assets !== undefined) return assets;
  try {
    const context = document.createElement("canvas").getContext("webgl2");
    if (!context) return assets = null;
    const maxSize = context.getParameter(context.MAX_TEXTURE_SIZE);
    context.getExtension("WEBGL_lose_context")?.loseContext();
    assets = flightAssets(document.documentElement.clientWidth, maxSize);
    for (const url of [...assets.rig, assets.lighting, ...assets.maps, assets.detail]) {
      const hint = document.createElement("link");
      hint.rel = "preload";
      hint.as = url.endsWith(".webp") ? "image" : "fetch";
      hint.crossOrigin = "anonymous";
      hint.href = url;
      document.head.append(hint);
    }
    return assets;
  } catch {
    return assets = null;
  }
}

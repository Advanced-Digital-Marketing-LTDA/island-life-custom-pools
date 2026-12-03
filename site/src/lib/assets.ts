// Images and videos live on the CDN (Bunny, folder "public"), not in Git. Content stores a path such as
// "/images/hero-video-poster.webp"; at build time every "/images/..." and "/videos/..." path becomes its CDN address.
// To add a photo or video, upload it to the CDN's public/images or public/videos folder and use that path in Tina.
export const assetBase = 'https://ilcpmedia.b-cdn.net/public';

const onCdn = /^\/(images|videos)\/\S+$/;

export function withAssetUrls<T>(value: T): T {
  if (typeof value === 'string') return (onCdn.test(value) ? assetBase + value : value) as T;
  if (Array.isArray(value)) return value.map(withAssetUrls) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withAssetUrls(item)])) as T;
  return value;
}

// Bunny Optimizer resizes on request with ?width=N. With Optimizer off the parameter is ignored and the full file is served, so this is safe to ship before it is switched on.
const widths = [480, 720, 960, 1280];
export function responsive(src: string, sizes = '100vw') {
  if (!src.startsWith(assetBase + '/images/') || !src.endsWith('.webp')) return { src };
  return { src, srcset: widths.map((w) => `${src}?width=${w}&quality=70 ${w}w`).join(', '), sizes };
}

// For a CDN picture always shown at one small size (a badge or a logo): a copy at that width for 1x screens, one at twice it
// for 2x, and the original for sharper screens. When the original is narrower than twice the width, it serves 2x and up.
export function fixedWidth(src: string, cssWidth: number, naturalWidth = Infinity) {
  if (!src.startsWith(assetBase + '/images/') || !src.endsWith('.webp')) return { src };
  const doubled = cssWidth * 2 < naturalWidth ? `${src}?width=${cssWidth * 2} 2x, ${src} 3x` : `${src} 2x`;
  return { src, srcset: `${src}?width=${cssWidth} 1x, ${doubled}` };
}

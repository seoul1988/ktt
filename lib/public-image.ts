// Only optimize public images hosted in KTOWN's own storage.
export function publicImageUrl(source: string | null | undefined, width: 384 | 640 | 1200 = 640): string {
  if (!source) return "/event.png";
  try {
    const url = new URL(source);
    if (url.protocol !== "https:" || url.hostname !== "zultqdhzynoftvaglant.supabase.co" ||
        !url.pathname.startsWith("/storage/v1/object/public/") ||
        /\.(svg|gif)$/i.test(url.pathname)) return source;
    return "/_next/image?url=" + encodeURIComponent(source) + "&w=" + width + "&q=75";
  } catch {
    return source;
  }
}

import Link from "next/link";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

import { supabase } from "../../../lib/supabase";
import BottomNav from "../../components/BottomNav";
import CommunityBottomNav from "../../components/CommunityBottomNav";
import BusinessMediaViewer from "../../components/BusinessMediaViewer";
import ProfileButton from "../../components/ProfileButton";
import BusinessCopyButton from "../../components/BusinessCopyButton";
import BusinessDirectionsButton from "../../components/BusinessDirectionsButton";

function timeTextToMinutes(timeText?: string | null) {
  if (!timeText) return null;

  const match = timeText.match(
    /^(\d{1,2}):(\d{2})\s?(AM|PM)$/i,
  );

  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);

  if (
    match[3].toUpperCase() === "PM" &&
    hour !== 12
  ) {
    hour += 12;
  }

  if (
    match[3].toUpperCase() === "AM" &&
    hour === 12
  ) {
    hour = 0;
  }

  return hour * 60 + minute;
}

function getOpenStatus(hours?: string | null) {
  if (!hours) {
    return {
      open: false,
      text: "Hours not available",
    };
  }

  const now = new Date();

  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: "America/New_York",
  }).format(now);

  const currentMinutes = now
    .toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/New_York",
    })
    .split(":")
    .map(Number)
    .reduce((a, b) => a * 60 + b);

  const line = hours
    .split("\n")
    .find((value) => value.trim().startsWith(today));

  if (!line) {
    return {
      open: false,
      text: "Closed",
    };
  }

  if (line.toLowerCase().includes("closed")) {
    return {
      open: false,
      text: "Closed Today",
    };
  }

  const main = line
    .split("/ Break")[0]
    .replace(today, "")
    .trim();

  const [openText, closeText] = main.split(" - ");

  const open = timeTextToMinutes(openText);
  const close = timeTextToMinutes(closeText);

  const isOpen =
    open !== null &&
    close !== null &&
    currentMinutes >= open &&
    currentMinutes < close;

  return {
    open: isOpen,
    text: isOpen ? "Open" : "Closed",
  };
}

function getTodayHours(hours?: string | null) {
  if (!hours) return "Hours not available";

  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: "America/New_York",
  }).format(new Date());

  return (
    hours
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.startsWith(today)) ||
    "Hours not available"
  );
}

type SearchParams = Promise<{
  from?: string;
  returnTo?: string;
}>;

function normalizeCategory(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/s$/, "");
}

function getBackHref(
  from?: string,
  returnTo?: string,
) {
  const safeReturnTo =
    typeof returnTo === "string" &&
    returnTo.startsWith("/") &&
    !returnTo.startsWith("//")
      ? returnTo
      : null;

  if (safeReturnTo) {
    return safeReturnTo;
  }

  switch (from) {
    case "community-search":
      return "/community/search";
    case "community-directory":
      return "/community/directory";
    case "community-map":
      return "/community/map";
    case "community":
      return "/community";
    case "search":
      return "/search";
    default:
      return "/map";
  }
}

async function createAuthenticatedSupabaseClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },

        setAll(
          cookiesToSet: {
            name: string;
            value: string;
            options?: Record<string, unknown>;
          }[],
        ) {
          try {
            cookiesToSet.forEach(
              ({ name, value, options }) => {
                cookieStore.set(
                  name,
                  value,
                  options,
                );
              },
            );
          } catch {
            /*
              Server Component 렌더링 중에는
              쿠키 변경이 허용되지 않을 수 있습니다.
            */
          }
        },
      },
    },
  );
}

export default async function BusinessPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const { from, returnTo } = await searchParams;
  const backHref = getBackHref(from, returnTo);

  /*
   * 로그인 사용자 확인용 Supabase 클라이언트
   */
  const authSupabase =
    await createAuthenticatedSupabaseClient();

  const {
    data: { user },
  } = await authSupabase.auth.getUser();

  /*
   * 비즈니스 정보
   */
  const { data: spot, error } = await supabase
    .from("businesses")
    .select("*")
    .eq("id", id)
    .single();

  if (!spot || error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F8F3EC]">
        <div className="text-center">
          <p className="text-lg font-extrabold text-[#172033]">
            Business not found
          </p>

          <Link
            href={backHref}
            className="mt-4 inline-block rounded-full bg-[#172033] px-5 py-2 text-sm font-bold text-white"
          >
            Back to Map
          </Link>
        </div>
      </main>
    );
  }

  /*
   * 관리자 권한 확인
   */
  let userRole: string | null = null;

  if (user) {
    const { data: profile } = await authSupabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    userRole = profile?.role || null;
  }

  const isAdmin =
    userRole === "admin" ||
    userRole === "super_admin";

  /*
   * 비즈니스 오너 확인
   *
   * 오너 권한은 business_owners 테이블에서 확인합니다.
   * 기존 businesses.owner_id / businesses.user_id 값도
   * 이전 데이터 호환을 위해 함께 확인합니다.
   */
  let isRegisteredOwner = false;

  if (user?.id) {
    const { data: ownerRow, error: ownerError } =
      await authSupabase
        .from("business_owners")
        .select("business_id")
        .eq("business_id", spot.id)
        .eq("user_id", user.id)
        .maybeSingle();

    if (!ownerError && ownerRow) {
      isRegisteredOwner = true;
    }
  }

  const isLegacyOwner =
    Boolean(user?.id) &&
    (spot.owner_id === user?.id ||
      spot.user_id === user?.id);

  const isOwner =
    isRegisteredOwner || isLegacyOwner;

  const canManage = isOwner || isAdmin;

  /*
   * Community Map 카테고리
   */
  const { data: communityCategories } =
    await supabase
      .from("categories")
      .select("name")
      .eq("show_on_community_map", true);

  const spotCategories = String(
    spot.category || "",
  )
    .split(",")
    .map((item) => normalizeCategory(item))
    .filter(Boolean);

  const communityCategoryNames = (
    communityCategories || []
  ).map((category) =>
    normalizeCategory(category.name || ""),
  );

  const categoryMatchesCommunity =
    spotCategories.some((category) =>
      communityCategoryNames.includes(category),
    );

  const isCommunityBusiness =
    from === "community" ||
    from === "community-map" ||
    categoryMatchesCommunity;

  /*
   * 쿠폰
   */
  const now = new Date().toISOString();

  const { data: coupons } = await supabase
    .from("coupons")
    .select("*")
    .eq("business_id", id)
    .eq("active", true)
    .eq("status", "approved")
    .or(`end_date.is.null,end_date.gte.${now}`)
    .order("id", { ascending: false });

  const availableCoupons = (
    coupons || []
  ).filter((coupon) => {
    const usageLimit = Number(
      coupon.usage_limit || 0,
    );

    const usedCount = Number(
      coupon.used_count || 0,
    );

    if (
      usageLimit > 0 &&
      usedCount >= usageLimit
    ) {
      return false;
    }

    return true;
  });

  /*
   * 이미지
   */
  const images =
    spot.image_urls &&
    Array.isArray(spot.image_urls) &&
    spot.image_urls.length > 0
      ? spot.image_urls
      : [
          spot.image_url,
          spot.image_url_2,
          spot.image_url_3,
        ].filter(Boolean);

  /*
   * 비디오
   */
  const uploadedVideos =
    spot.video_urls &&
    Array.isArray(spot.video_urls) &&
    spot.video_urls.length > 0
      ? spot.video_urls
      : [];

  const videos = [
    ...uploadedVideos,
    ...(spot.external_video_url
      ? [spot.external_video_url]
      : []),
  ].filter(Boolean);

  const status = getOpenStatus(spot.hours);
  const todayHours = getTodayHours(spot.hours);

  return (
    <main className="min-h-screen bg-[#F8F3EC] pb-28 text-[#172033]">
      <div className="mx-auto max-w-xl">
        <header className="sticky top-0 z-50 bg-[#F8F3EC]/95 shadow-sm backdrop-blur">
          <div className="flex h-14 items-center justify-between gap-3 px-4">
            <Link
              href={backHref}
              className="shrink-0 text-sm font-extrabold text-[#172033]"
            >
              ← Back
            </Link>

            <h1 className="min-w-0 flex-1 truncate text-center text-lg font-extrabold">
              {spot.name}
            </h1>

            <div className="flex h-10 w-10 shrink-0 items-center justify-center">
              <ProfileButton />
            </div>
          </div>
        </header>

        <BusinessMediaViewer
          images={images}
          videos={videos}
          name={spot.name}
        />

        <section className="px-5 pb-32 pt-5">
          {/* 카테고리, 도시, 영업 상태, 쿠폰, 관리 버튼 */}
          <div className="flex w-full items-center gap-3">
            <p className="min-w-0 flex-1 text-sm text-gray-600">
              {spot.category} · {spot.city || "Triangle"} ·{" "}
              <span
                className={
                  status.open
                    ? "font-bold text-green-600"
                    : "font-bold text-red-500"
                }
              >
                {status.text}
              </span>
            </p>

            <div className="ml-auto flex shrink-0 items-center gap-2">
              {availableCoupons.length > 0 && (
                <Link
                  href="/coupons"
                  aria-label={`View coupons for ${spot.name}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#F1C7C2] bg-[#FFF1EF] px-3 py-1.5 text-xs font-extrabold tracking-[0.04em] text-[#B9362A] shadow-sm transition active:scale-95"
                >
                  <span aria-hidden="true">🎟️</span>
                  <span>COUPON</span>
                  {availableCoupons.length > 1 && (
                    <span className="rounded-full bg-[#B9362A] px-1.5 py-0.5 text-[10px] leading-none text-white">
                      {availableCoupons.length}
                    </span>
                  )}
                </Link>
              )}

              {canManage && (
                <Link
                  href={`/business/${spot.id}/edit`}
                  className="rounded bg-blue-600 px-3 py-1 text-xs font-bold text-white"
                >
                  Edit
                </Link>
              )}
            </div>
          </div>

          <div className="mt-6 grid grid-cols-5 items-start text-center text-[11px] font-semibold text-gray-700">
            <a
              href={spot.phone ? `tel:${spot.phone}` : "#"}
              aria-label={`Call ${spot.name}`}
              className="flex min-w-0 flex-col items-center justify-start gap-1 active:scale-95"
            >
              <span className="flex h-8 items-center justify-center text-2xl leading-none">
                ☎
              </span>
              <span>Call</span>
            </a>

            <BusinessDirectionsButton
              businessName={spot.name}
              address={spot.address}
              city={spot.city}
              isOpen={status.open}
            />

            <a
              href={`sms:?&body=${encodeURIComponent(
                `${spot.name} - ${
                  spot.address ||
                  spot.city ||
                  "Triangle Area"
                } https://www.ktowntriangle.com/business/${spot.id}`,
              )}`}
              aria-label={`Share ${spot.name}`}
              className="flex min-w-0 flex-col items-center justify-start gap-1 active:scale-95"
            >
              <span className="flex h-8 items-center justify-center text-2xl leading-none">
                ⌲
              </span>
              <span>Share</span>
            </a>

            <BusinessCopyButton />

            <div className="flex min-w-0 flex-col items-center justify-start gap-1 text-center">
              <span className="flex h-8 items-center justify-center text-2xl leading-none">
                ⭐
              </span>

              <span className="font-bold leading-none">
                {spot.rating
                  ? Number(spot.rating).toFixed(1)
                  : "-"}
              </span>

              <span className="text-[9px] leading-none text-gray-500">
                {spot.review_count
                  ? `(${spot.review_count})`
                  : ""}
              </span>
            </div>
          </div>

          {spot.brand_code && (
            <a href={`/order?brandId=${encodeURIComponent(spot.brand_code)}`} className="mt-5 flex items-center justify-center rounded-2xl bg-[#b64032] px-5 py-4 text-sm font-black text-white">
              Online Order · Choose Location
            </a>
          )}

          <hr className="my-5 border-gray-200" />

          <div className="space-y-2 text-[15px] leading-5">
            <p>
              <span className="font-semibold">
                Address:{" "}
              </span>

              {spot.address ||
                "Address not available"}
            </p>

            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">Hours:</span>

                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${
                    status.open
                      ? "bg-green-100 text-green-700"
                      : "bg-red-100 text-red-600"
                  }`}
                >
                  {status.open ? "Open" : "Closed"}
                </span>
              </div>

              <div className="mt-2 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
                <p className="font-semibold text-[#172033]">
                  {todayHours}
                </p>

                {spot.hours && spot.hours.trim() !== todayHours.trim() && (
                  <details className="group mt-2">
                    <summary className="cursor-pointer list-none text-sm font-black text-[#C4483A]">
                      <span className="group-open:hidden">View All Hours ▼</span>
                      <span className="hidden group-open:inline">Hide Hours ▲</span>
                    </summary>

                    <div className="mt-3 whitespace-pre-wrap border-t border-gray-200 pt-3 font-sans text-sm leading-6 text-gray-700">
                      {spot.hours}
                    </div>
                  </details>
                )}
              </div>
            </div>

            {spot.break_start &&
              spot.break_end && (
                <p>
                  <span className="font-semibold">
                    Break Time:{" "}
                  </span>

                  {spot.break_start} –{" "}
                  {spot.break_end}
                </p>
              )}

            {spot.closed_days && (
              <p>
                <span className="font-semibold">
                  Closed:{" "}
                </span>

                Every {spot.closed_days}
              </p>
            )}

            <p>
              <span className="font-semibold">
                Phone:{" "}
              </span>

              {spot.phone || "Not available"}
            </p>

            {spot.website_url && (
              <p>
                <span className="font-semibold">
                  Website:{" "}
                </span>

                <a
                  href={spot.website_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-words text-[#2453A6] underline"
                >
                  {spot.website_url}
                </a>
              </p>
            )}

            {spot.instagram_url && (
              <p>
                <span className="font-semibold">
                  Instagram:{" "}
                </span>

                <a
                  href={spot.instagram_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-words text-[#2453A6] underline"
                >
                  {spot.instagram_url}
                </a>
              </p>
            )}
          </div>

          <div className="my-6 h-px bg-[#E5DED5]" />

          <section className="overflow-hidden rounded-2xl border border-[#E2DDD5] bg-white/75 shadow-[0_1px_2px_rgba(23,32,51,0.04)]">
            <div className="border-b border-[#E8E3DC] bg-[#F5F3F0] px-4 py-3">
              <h2 className="text-[17px] font-extrabold tracking-[-0.01em] text-[#172033]">
                Menu
              </h2>
            </div>

            <div className="px-4 py-4">
              <div className="divide-y divide-[#ECE8E2] text-[14px] leading-6">
                {spot.menu_item_1 && (
                  <div className="flex items-start justify-between gap-4 py-2 first:pt-0">
                    <span className="min-w-0 flex-1 font-medium text-gray-800">
                      {spot.menu_item_1}
                    </span>
                    <span className="shrink-0 font-semibold text-[#172033]">
                      {spot.menu_price_1 ||
                        "Price not listed"}
                    </span>
                  </div>
                )}

                {spot.menu_item_2 && (
                  <div className="flex items-start justify-between gap-4 py-2">
                    <span className="min-w-0 flex-1 font-medium text-gray-800">
                      {spot.menu_item_2}
                    </span>
                    <span className="shrink-0 font-semibold text-[#172033]">
                      {spot.menu_price_2 ||
                        "Price not listed"}
                    </span>
                  </div>
                )}

                {spot.menu_item_3 && (
                  <div className="flex items-start justify-between gap-4 py-2 last:pb-0">
                    <span className="min-w-0 flex-1 font-medium text-gray-800">
                      {spot.menu_item_3}
                    </span>
                    <span className="shrink-0 font-semibold text-[#172033]">
                      {spot.menu_price_3 ||
                        "Price not listed"}
                    </span>
                  </div>
                )}

                {!spot.menu_item_1 &&
                  !spot.menu_item_2 &&
                  !spot.menu_item_3 && (
                    <p className="py-1 text-gray-500">
                      Menu information is not available yet.
                    </p>
                  )}
              </div>

              {spot.menu_url && (
                <a
                  href={spot.menu_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex min-h-10 touch-manipulation items-center justify-center rounded-xl border border-[#D8D2CA] bg-white px-4 text-[13px] font-bold text-[#39465E] transition-colors hover:bg-[#F7F5F2] active:bg-[#EEEAE5]"
                >
                  View Full Menu
                </a>
              )}
            </div>
          </section>

          <section className="mt-4 overflow-hidden rounded-2xl border border-[#E2DDD5] bg-white/75 shadow-[0_1px_2px_rgba(23,32,51,0.04)]">
            <div className="border-b border-[#E8E3DC] bg-[#F5F3F0] px-4 py-3">
              <h2 className="text-[17px] font-extrabold tracking-[-0.01em] text-[#172033]">
                About
              </h2>
            </div>

            <div className="px-4 py-4">
              <p className="whitespace-pre-line text-[14px] leading-7 text-gray-700">
                {spot.description ||
                  "No description yet."}
              </p>
            </div>
          </section>

        </section>
      </div>

      {from === "community" ||
      from === "community-map" ||
      from === "community-search" ||
      from === "community-directory" ? (
        <CommunityBottomNav activeNav="community" />
      ) : from === "search" ? (
        <BottomNav activeNav="search" />
      ) : (
        <BottomNav activeNav="map" />
      )}
    </main>
  );
}
"use client";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useState } from "react";
import MenuOptionGroup from "./MenuOptionGroup";
import type { OptionSelectionState, RestaurantMenuItem } from "./types";
import { getOptionGroups, groupKey, optionKey } from "./types";

export type MenuOrderDraft = {
  item: RestaurantMenuItem;
  quantity: number;
  instructions: string;
  selections: OptionSelectionState;
  unitPrice: number;
  totalPrice: number;
};

export type MenuDealDisplay = {
  id: string;
  name: string;
  type:
    | "buy_x_get_y"
    | "spend_get_item"
    | "amount_off"
    | "percent_off"
    | "item_percent_off"
    | "free_delivery";
  discountValue?: number;
  rewardChoices: Array<{
    name: string;
    price: number;
    discountPercent: number;
  }>;
  rewardSelectCount?: number;
};

type Props = {
  item: RestaurantMenuItem;
  backgroundColor: string;
  textColor: string;
  orderEnabled?: boolean;
  orderingClosed?: boolean;
  orderingClosedReason?: string;
  dealPromotions?: MenuDealDisplay[];
  selectedPromotionRewards?: Record<string, MenuDealDisplay["rewardChoices"]>;
  onPromotionRewardChange?: (promotionId: string, choices: MenuDealDisplay["rewardChoices"]) => void;
  onAddToOrder?: (draft: MenuOrderDraft) => void;
  onClose: () => void;
};

function toSafeInteger(value: unknown) {
  return Math.max(0, Math.floor(Number(value) || 0));
}

function getGroupRules(group: ReturnType<typeof getOptionGroups>[number]) {
  const name = String(group.name || "");

  const requiredMatch = name.match(/(\d+)\s*required/i);
  const maximumMatch = name.match(/(\d+)\s*maximum/i);

  const explicitMin = toSafeInteger(group.minSelect);
  const parsedMin = requiredMatch ? toSafeInteger(requiredMatch[1]) : 0;

  const minimum =
    explicitMin > 0
      ? explicitMin
      : parsedMin > 0
        ? parsedMin
        : group.required
          ? 1
          : 0;

  const explicitMaximum =
    group.maxSelect == null
      ? null
      : toSafeInteger(group.maxSelect);

  const parsedMaximum =
    maximumMatch
      ? toSafeInteger(maximumMatch[1])
      : null;

  const maximum =
    explicitMaximum != null && explicitMaximum > 0
      ? explicitMaximum
      : parsedMaximum != null && parsedMaximum > 0
        ? parsedMaximum
        : null;

  return { minimum, maximum };
}

function getGroupMaximum(group: ReturnType<typeof getOptionGroups>[number]) {
  return getGroupRules(group).maximum;
}

function getRawGroupDescription(
  item: RestaurantMenuItem,
  groupIndex: number,
) {
  const rawItem = item as RestaurantMenuItem & {
    option_groups?: Array<{ description?: string | null }>;
    optionGroups?: Array<{ description?: string | null }>;
    menu_option_groups?: Array<{ description?: string | null }>;
  };

  const rawGroups =
    rawItem.option_groups ??
    rawItem.optionGroups ??
    rawItem.menu_option_groups ??
    [];

  return String(rawGroups[groupIndex]?.description || "").trim();
}

function normalizeSelections(
  groups: ReturnType<typeof getOptionGroups>,
  source: OptionSelectionState,
): OptionSelectionState {
  const result: OptionSelectionState = {};

  groups.forEach((group, groupIndex) => {
    const gKey = groupKey(group, groupIndex);
    const rawGroup = source[gKey] || {};
    const maximum = getGroupMaximum(group);

    let remaining =
      maximum == null ? Number.POSITIVE_INFINITY : maximum;

    const nextGroup: Record<string, number> = {};

    group.options.forEach((option, optionIndex) => {
      if (option.soldOut || remaining <= 0) return;

      const oKey = optionKey(option, optionIndex);
      const rawRequested = toSafeInteger(rawGroup[oKey]);
      const requested = option.quantitySelect ? rawRequested : Math.min(1, rawRequested);

      const allowed =
        maximum == null
          ? requested
          : Math.min(requested, Math.max(0, remaining));

      if (allowed > 0) {
        nextGroup[oKey] = allowed;

        if (maximum != null) {
          remaining = Math.max(0, remaining - allowed);
        }
      }
    });

    if (Object.keys(nextGroup).length > 0) {
      result[gKey] = nextGroup;
    }
  });

  return result;
}

function selectionStatesEqual(
  a: OptionSelectionState,
  b: OptionSelectionState,
) {
  const aGroups = Object.keys(a);
  const bGroups = Object.keys(b);

  if (aGroups.length !== bGroups.length) return false;

  for (const gKey of aGroups) {
    const aGroup = a[gKey] || {};
    const bGroup = b[gKey] || {};

    const aKeys = Object.keys(aGroup);
    const bKeys = Object.keys(bGroup);

    if (aKeys.length !== bKeys.length) return false;

    for (const oKey of aKeys) {
      if (toSafeInteger(aGroup[oKey]) !== toSafeInteger(bGroup[oKey])) {
        return false;
      }
    }
  }

  return true;
}

function CollapsibleSubOptions({ group, groupIndex, quantities, onSetQuantity }: {
  group: ReturnType<typeof getOptionGroups>[number];
  groupIndex: number;
  quantities: Record<string, number>;
  onSetQuantity: (index: number, quantity: number) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const count = Object.values(quantities).reduce((sum, value) => sum + toSafeInteger(value), 0);
  const { maximum } = getGroupRules(group);
  useEffect(() => {
    setCollapsed(maximum != null && maximum > 0 && count >= maximum);
  }, [count, maximum]);
  const summary = group.options.map((option, index) => {
    const quantity = toSafeInteger(quantities[optionKey(option, index)]);
    return quantity > 0 ? `${option.name}${quantity > 1 ? ` ×${quantity}` : ""}` : "";
  }).filter(Boolean).join(", ");
  return <div>
    <button type="button" className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}>
      <span className="text-sm font-bold text-red-600">{group.name}</span>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-500 text-white" aria-hidden="true">{collapsed ? "⌄" : "⌃"}</span>
    </button>
    {summary ? <p className="mt-2 text-xs text-gray-700">{summary}</p> : null}
    {!collapsed ? <MenuOptionGroup group={group} groupIndex={groupIndex} quantities={quantities} onSetQuantity={onSetQuantity} /> : null}
  </div>;
}

export default function MenuItemModal({
  item,
  backgroundColor,
  textColor,
  orderEnabled = false,
  orderingClosed = false,
  orderingClosedReason = "",
  dealPromotions = [],
  selectedPromotionRewards = {},
  onPromotionRewardChange,
  onAddToOrder,
  onClose,
}: Props) {
  const groups = useMemo(() => {
    const rawGroups = getOptionGroups(item);
    const seen = new Set<string>();

    return rawGroups.filter((group) => {
      const signature = JSON.stringify({
        name: String(group.name || "").trim().toLowerCase(),
        description: String((group as any)?.description || "").trim().toLowerCase(),
        required: Boolean(group.required),
        minSelect: toSafeInteger(group.minSelect),
        maxSelect:
          group.maxSelect == null ? null : toSafeInteger(group.maxSelect),
        subOptionGroupNo:
          (group as any)?.subOptionGroupNo == null
            ? null
            : Number((group as any)?.subOptionGroupNo),
        isSubOptionOnly: Boolean((group as any)?.isSubOptionOnly),
        options: (Array.isArray(group.options) ? group.options : []).map((option) => ({
          name: String(option?.name || "").trim().toLowerCase(),
          priceDelta: Number(option?.priceDelta || 0),
          soldOut: Boolean(option?.soldOut),
          quantitySelect: Boolean(option.quantitySelect),
          useSubOption: Boolean((option as any)?.useSubOption),
          subOptionGroupNo:
            (option as any)?.subOptionGroupNo == null
              ? null
              : Number((option as any)?.subOptionGroupNo),
        })),
      });

      if (seen.has(signature)) return false;
      seen.add(signature);
      return true;
    });
  }, [item]);

  // 이 state 자체가 항상 그룹 maximum 안에 있도록 유지한다.
  const [selections, setSelections] = useState<OptionSelectionState>({});
  const [menuQuantity, setMenuQuantity] = useState(1);
  const [instructions, setInstructions] = useState("");
  const [originalImageOpen, setOriginalImageOpen] = useState(false);
  const [isIPhone, setIsIPhone] = useState(false);

  useEffect(() => {
    const ua = window.navigator.userAgent || "";
    setIsIPhone(/iPhone/i.test(ua));
  }, []);

  // Combo It! 그룹만 기본 접힘으로 표시합니다.
  // REQUIRED 그룹과 나머지 OPTION 그룹은 기존처럼 항상 펼쳐진 상태를 유지합니다.
  const [comboItOpen, setComboItOpen] = useState(false);

  /*
   * Fast Refresh, 이전 코드, 오래된 state 등으로
   * 4 maximum 그룹 안에 8/9 같은 값이 남아 있어도 즉시 정리한다.
   *
   * 예:
   * max 4
   * { cucumber: 9 } -> { cucumber: 4 }
   * { cucumber: 3, ranch: 3 } -> { cucumber: 3, ranch: 1 }
   */
  useEffect(() => {
    setSelections((current) => {
      const normalized = normalizeSelections(groups, current);

      return selectionStatesEqual(current, normalized)
        ? current
        : normalized;
    });
  }, [groups]);

  function setOptionQuantity(
    groupIndex: number,
    optionIndex: number,
    requestedQuantity: number,
  ) {
    const group = groups[groupIndex];
    const option = group?.options?.[optionIndex];

    if (!group || !option || option.soldOut) return;

    const gKey = groupKey(group, groupIndex);
    const oKey = optionKey(option, optionIndex);
    const maximum = getGroupMaximum(group);
    const rawRequested = toSafeInteger(requestedQuantity);
    const requested = option.quantitySelect ? rawRequested : Math.min(1, rawRequested);

    setSelections((current) => {
      /*
       * 먼저 현재 state 전체를 정상화한다.
       * 이미 8/9 같은 잘못된 값이 있다면 이 시점에서 제거된다.
       */
      const normalizedCurrent = normalizeSelections(groups, current);
      const currentGroup = normalizedCurrent[gKey] || {};

      /*
       * 변경하려는 옵션을 제외한 "다른 옵션들의 총 수량".
       */
      const otherTotal = group.options.reduce(
        (sum, otherOption, otherIndex) => {
          if (otherIndex === optionIndex) return sum;

          const otherKey = optionKey(otherOption, otherIndex);

          return sum + toSafeInteger(currentGroup[otherKey]);
        },
        0,
      );

      /*
       * 그룹 max가 4라면:
       *
       * 다른 옵션 합계 0 -> 현재 옵션 최대 4
       * 다른 옵션 합계 1 -> 현재 옵션 최대 3
       * 다른 옵션 합계 3 -> 현재 옵션 최대 1
       * 다른 옵션 합계 4 -> 현재 옵션 최대 0
       */
      const availableForThisOption =
        maximum == null
          ? Number.POSITIVE_INFINITY
          : Math.max(0, maximum - otherTotal);

      const allowedQuantity =
        maximum == null
          ? requested
          : Math.min(requested, availableForThisOption);

      const nextGroup: Record<string, number> = {
        ...currentGroup,
      };

      if (allowedQuantity > 0) {
        nextGroup[oKey] = allowedQuantity;
      } else {
        delete nextGroup[oKey];
      }

      const next: OptionSelectionState = {
        ...normalizedCurrent,
      };

      if (Object.keys(nextGroup).length > 0) {
        next[gKey] = nextGroup;
      } else {
        delete next[gKey];
      }

      // 부모를 해제하거나 같은 그룹의 다른 항목으로 바꾸면 이전 자식 선택을 즉시 제거합니다.
      // 같은 SUB 번호를 참조하는 부모로 바꿀 때에도 이전 선택을 넘기지 않습니다.
      if (!group.isSubOptionOnly) {
        group.options.forEach((previousOption, previousIndex) => {
          const previousKey = optionKey(previousOption, previousIndex);
          if (!previousOption.useSubOption || !previousOption.subOptionGroupNo ||
              toSafeInteger(currentGroup[previousKey]) <= 0 ||
              toSafeInteger(nextGroup[previousKey]) > 0) return;
          groups.forEach((child, childIndex) => {
            if (child.isSubOptionOnly && child.subOptionGroupNo === previousOption.subOptionGroupNo) {
              delete next[groupKey(child, childIndex)];
            }
          });
        });
      }

      /*
       * 마지막으로 한 번 더 전체 그룹을 normalize.
       * 어떠한 호출 경로에서도 maximum 초과 state가 저장되지 않는다.
       */
      return normalizeSelections(groups, next);
    });
  }

  /*
   * 렌더링, 가격 계산, validation 모두 같은 normalized state 사용.
   * 화면 숫자와 실제 주문 state가 서로 달라지는 것을 막는다.
   */
  const safeSelections = useMemo(
    () => normalizeSelections(groups, selections),
    [groups, selections],
  );

  const activeChildGroupIndexes = useMemo(() => {
    const indexes = new Set<number>();

    groups.forEach((group, groupIndex) => {
      if (Boolean((group as any)?.isSubOptionOnly)) return;

      const values =
        safeSelections[groupKey(group, groupIndex)] || {};

      group.options.forEach((option, optionIndex) => {
        const quantity = toSafeInteger(
          values[optionKey(option, optionIndex)],
        );

        const useSubOption = Boolean(
          (option as any)?.useSubOption,
        );

        const subOptionGroupNo = Number(
          (option as any)?.subOptionGroupNo || 0,
        );

        if (
          quantity <= 0 ||
          !useSubOption ||
          !Number.isInteger(subOptionGroupNo) ||
          subOptionGroupNo <= 0
        ) {
          return;
        }

        groups.forEach((candidate, candidateIndex) => {
          if (
            Boolean((candidate as any)?.isSubOptionOnly) &&
            Number((candidate as any)?.subOptionGroupNo || 0) ===
              subOptionGroupNo
          ) {
            indexes.add(candidateIndex);
          }
        });
      });
    });

    return indexes;
  }, [groups, safeSelections]);

  useEffect(() => {
    setSelections((current) => {
      let changed = false;
      const next: OptionSelectionState = { ...current };

      groups.forEach((group, groupIndex) => {
        if (
          !Boolean((group as any)?.isSubOptionOnly) ||
          activeChildGroupIndexes.has(groupIndex)
        ) {
          return;
        }

        const gKey = groupKey(group, groupIndex);

        if (next[gKey]) {
          delete next[gKey];
          changed = true;
        }
      });

      return changed ? next : current;
    });
  }, [groups, activeChildGroupIndexes]);

  const optionExtra = groups.reduce(
    (groupTotal, group, groupIndex) => {
      if (group.isSubOptionOnly && !activeChildGroupIndexes.has(groupIndex)) return groupTotal;
      const values =
        safeSelections[groupKey(group, groupIndex)] || {};

      return (
        groupTotal +
        group.options.reduce(
          (optionTotal, option, optionIndex) => {
            const quantity = toSafeInteger(
              values[optionKey(option, optionIndex)],
            );

            return (
              optionTotal +
              quantity * Number(option.priceDelta || 0)
            );
          },
          0,
        )
      );
    },
    0,
  );

  const optionsValid = groups.every((group, groupIndex) => {
    const isSubOptionOnly = Boolean(
      (group as any)?.isSubOptionOnly,
    );

    if (
      isSubOptionOnly &&
      !activeChildGroupIndexes.has(groupIndex)
    ) {
      return true;
    }

    const values =
      safeSelections[groupKey(group, groupIndex)] || {};

    const count = group.options.reduce(
      (sum, option, optionIndex) =>
        sum +
        toSafeInteger(
          values[optionKey(option, optionIndex)],
        ),
      0,
    );

    const { minimum, maximum } = getGroupRules(group);

    return (
      count >= minimum &&
      (maximum == null || count <= maximum)
    );
  });

  const itemPercentDeal = dealPromotions
    .filter((promotion) => promotion.type === "item_percent_off")
    .sort(
      (a, b) =>
        Number(b.discountValue || 0) - Number(a.discountValue || 0),
    )[0];

  const itemDiscountPercent = Math.max(
    0,
    Math.min(100, Number(itemPercentDeal?.discountValue || 0)),
  );

  const discountedBasePrice = Math.max(0, Number(item.price || 0));

  const regularBasePrice =
    itemDiscountPercent > 0 && itemDiscountPercent < 100
      ? discountedBasePrice / (1 - itemDiscountPercent / 100)
      : discountedBasePrice;

  const unitPrice = Math.max(
    0,
    discountedBasePrice + optionExtra,
  );

  const totalPrice =
    unitPrice * Math.max(1, menuQuantity);

  function handleAddToOrder() {
    if (!orderEnabled || orderingClosed || !optionsValid) return;

    onAddToOrder?.({
      item,
      quantity: Math.max(1, menuQuantity),
      instructions: instructions.trim(),
      selections: safeSelections,
      unitPrice,
      totalPrice,
    });
  }

  const addButtonDisabled = !orderEnabled || orderingClosed || !optionsValid;

  /*
   * 화면 표시 순서만 정리합니다.
   * 실제 groups 배열의 index는 그대로 보존해야 selections / validation / 가격 계산이
   * 기존과 동일하게 동작하므로 originalIndex를 함께 들고 정렬합니다.
   *
   * 표시 순서:
   * 관리자 출력 번호가 낮은 순서. 같은 번호는 기존 순서를 유지합니다.
   */
  const displayGroups = useMemo(
    () =>
      groups
        .map((group, originalIndex) => ({
          group,
          originalIndex,
          isRequired: getGroupRules(group).minimum > 0,
          isComboIt: /\bcombo\s*it!?\b/i.test(String(group.name || "").trim()),
          receiptPrintOrder: Number(
            (group as any)?.receiptPrintOrder ??
              (group as any)?.receipt_print_order ??
              999,
          ),
        }))
        .filter(
          (row) => !Boolean((row.group as any)?.isSubOptionOnly),
        )
        .sort((a, b) => {
          // 필수 그룹 먼저, 이후 관리자 출력 번호 순으로 표시합니다.
          if (a.isRequired !== b.isRequired) return a.isRequired ? -1 : 1;
          const aOrder = Number.isFinite(a.receiptPrintOrder)
            ? a.receiptPrintOrder
            : 999;
          const bOrder = Number.isFinite(b.receiptPrintOrder)
            ? b.receiptPrintOrder
            : 999;

          return aOrder !== bOrder
            ? aOrder - bOrder
            : a.originalIndex - b.originalIndex;
        }),
    [groups],
  );

  function childGroupsForOption(
    parentGroup: ReturnType<typeof getOptionGroups>[number],
    parentIndex: number,
    optionIndex: number,
  ) {
    const option = parentGroup.options[optionIndex];
    if (!option) return [];

    const values =
      safeSelections[groupKey(parentGroup, parentIndex)] || {};

    const quantity = toSafeInteger(
      values[optionKey(option, optionIndex)],
    );

    const useSubOption = Boolean(
      (option as any)?.useSubOption,
    );

    const subOptionGroupNo = Number(
      (option as any)?.subOptionGroupNo || 0,
    );

    if (
      quantity <= 0 ||
      !useSubOption ||
      !Number.isInteger(subOptionGroupNo) ||
      subOptionGroupNo <= 0
    ) {
      return [];
    }

    return groups
      .map((candidate, candidateIndex) => ({
        group: candidate,
        originalIndex: candidateIndex,
      }))
      .filter(
        ({ group }) =>
          Boolean((group as any)?.isSubOptionOnly) &&
          Number((group as any)?.subOptionGroupNo || 0) ===
            subOptionGroupNo,
      );
  }

  function renderChildGroupsForOption(
    parentGroup: ReturnType<typeof getOptionGroups>[number],
    parentIndex: number,
    optionIndex: number,
  ) {
    const children = childGroupsForOption(
      parentGroup,
      parentIndex,
      optionIndex,
    );

    if (children.length === 0) return null;

    return (
      <div className="pb-3 pl-3">
        <div className="space-y-3 border-l-4 border-violet-300 pl-3">
          {children.map(({ group, originalIndex }) => {
            const childKey = groupKey(group, originalIndex);
            const description = String(
              (group as any)?.description || "",
            ).trim();

            return (
              <div
                key={`sub-option-${parentIndex}-${optionIndex}-${childKey}`}
                className="rounded-xl border border-violet-200 bg-violet-50/80 p-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-violet-700">
                      Sub Option
                    </p>
                    {description ? (
                      <p className="mt-1 text-[11px] font-bold text-gray-600">
                        {description}
                      </p>
                    ) : null}
                  </div>

                  <span className="rounded-full bg-violet-100 px-2 py-1 text-[10px] font-black text-violet-700">
                    #{Number((group as any)?.subOptionGroupNo || 0)}
                  </span>
                </div>

                <CollapsibleSubOptions
                  group={group}
                  groupIndex={originalIndex}
                  quantities={safeSelections[childKey] || {}}
                  onSetQuantity={(childOptionIndex, quantity) =>
                    setOptionQuantity(
                      originalIndex,
                      childOptionIndex,
                      quantity,
                    )
                  }
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return createPortal(
    <>
      <div
        className={
          isIPhone
            ? "fixed inset-0 z-[12000] flex items-start justify-center overflow-hidden bg-black/60 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))]"
            : "fixed inset-0 z-[12000] flex items-center justify-center bg-black/60 pt-10 pb-4 px-2 sm:pt-12 sm:pb-6 sm:px-4"
        }
        onClick={onClose}
      >
        <div
          className={
            isIPhone
              ? "mt-1 flex h-[68dvh] max-h-[68dvh] w-[calc(100%-1rem)] max-w-[350px] flex-col overflow-hidden rounded-2xl shadow-2xl"
              : "flex max-h-[86vh] w-full flex-col overflow-hidden rounded-t-3xl shadow-2xl sm:w-[400px] sm:max-w-[400px] sm:rounded-3xl"
          }
          style={{
            backgroundColor: "#ffffff",
            color: "#111827",
            transform: isIPhone ? undefined : "translateY(18px)",
          }}
          onClick={(event) => event.stopPropagation()}
        >
          {item.image_url || item.thumbnail_url ? (
            <button
              type="button"
              className={
                isIPhone
                  ? "relative flex h-[105px] w-full shrink-0 cursor-zoom-in items-center justify-center overflow-hidden rounded-t-2xl bg-white p-1.5"
                  : "relative flex h-[190px] w-full shrink-0 cursor-zoom-in items-center justify-center overflow-hidden rounded-t-3xl bg-white p-2 sm:h-[210px]"
              }
              onClick={() => setOriginalImageOpen(true)}
              aria-label={`${item.name} 이미지 View Larger`}
            >
              <img
                src={
                  item.image_url ||
                  item.thumbnail_url ||
                  ""
                }
                alt={item.name}
                draggable={false}
                className="block h-full w-full select-none object-contain transition-transform duration-200 hover:scale-[1.02]"
              />

              <span className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-black/70 px-3 py-1.5 text-[10px] font-black text-white shadow-lg">
                View Larger
              </span>
            </button>
          ) : null}

          {dealPromotions.length ? (
            <div className="shrink-0 border-y border-orange-300 bg-orange-50 px-3 py-2 text-gray-950">
              {dealPromotions.map((promotion) => (
                <div key={`top-${promotion.id}`} className="flex items-start gap-2">
                  <span className="shrink-0 rounded-full bg-orange-500 px-2 py-1 text-[10px] font-black text-white">
                    🔥 DEAL
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-orange-900">{promotion.name}</p>
                    {promotion.type === "item_percent_off" ? (
                      <p className="mt-2 text-[11px] font-black text-green-700">
                        {Math.max(
                          0,
                          Math.min(100, Number(promotion.discountValue || 0)),
                        )}% OFF menu price · automatically applied
                      </p>
                    ) : null}

                    {promotion.type === "buy_x_get_y" && promotion.rewardChoices.length ? (
                      <div className="mt-1">
                        <p className="text-[12px] font-black leading-4 text-green-700">
                          GET: {promotion.rewardChoices.map((choice) => {
                            const percent = Math.max(0, Math.min(100, Number(choice.discountPercent) || 0));
                            return `${choice.name} ${percent >= 100 ? "FREE" : `${percent}% OFF`}`;
                          }).join(" / ")}
                        </p>
                        <p className="mt-0.5 text-[10px] font-bold text-orange-700">
                          Automatically added to your order when this deal qualifies.
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div
            className={
              isIPhone
                ? "min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5"
                : "min-h-0 flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-4"
            }
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="text-lg font-black leading-tight sm:text-xl">
                  {item.name}
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-lg font-black text-black"
                aria-label="Close menu details"
              >
                ×
              </button>
            </div>

            {item.price != null ? (
              <div className="mt-1 flex items-center gap-2">
                {itemDiscountPercent > 0 ? (
                  <span className="text-[12px] font-bold opacity-50 line-through">
                    ${Number(regularBasePrice).toFixed(2)}
                  </span>
                ) : null}
                <span className="text-[15px] font-black">
                  ${Number(discountedBasePrice).toFixed(2)}
                </span>
                {itemDiscountPercent > 0 ? (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-black text-green-700">
                    {itemDiscountPercent}% OFF
                  </span>
                ) : null}
              </div>
            ) : null}

            {item.description ? (
              <p className={
                  isIPhone
                    ? "mt-2 whitespace-pre-wrap text-xs font-medium leading-5 opacity-70"
                    : "mt-4 whitespace-pre-wrap text-sm font-medium leading-6 opacity-70"
                }>
                {item.description}
              </p>
            ) : null}

            {groups.length ? (
              <div className={isIPhone ? "mt-4 space-y-3" : "mt-6 space-y-5"}>
                {displayGroups.map(
                  ({
                    group,
                    originalIndex,
                    isComboIt,
                  }) => {
                    const gKey = groupKey(
                      group,
                      originalIndex,
                    );
                    const { maximum } = getGroupRules(group);
                    const groupDescription =
                      String((group as any)?.description || "").trim() ||
                      getRawGroupDescription(item, originalIndex);

                    const comboDescription =
                      groupDescription ||
                      (isComboIt
                        ? "Includes: Fries · Dipping Sauce · Drink"
                        : "");

                    // Combo It!만 기본 접힘 + 버튼 클릭 시 펼침
                    if (isComboIt) {
                      return (
                        <div
                          key={gKey}
                          className="rounded-2xl border border-amber-300 bg-amber-50/70 p-2.5"
                        >
                          {!comboItOpen ? (
                            <button
                              type="button"
                              onClick={() => setComboItOpen(true)}
                              className="flex w-full items-center justify-between gap-3 rounded-xl border-2 border-amber-400 bg-amber-300 px-4 py-3 text-left text-gray-950 shadow-sm transition hover:bg-amber-400 active:scale-[0.99]"
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-black">
                                  {group.name}
                                </span>
                                {comboDescription ? (
                                  <span className="mt-1 block whitespace-normal text-[11px] font-black leading-4 text-red-600">
                                    {comboDescription}
                                  </span>
                                ) : null}
                              </span>

                              <span className="shrink-0 rounded-full bg-gray-950 px-3 py-1.5 text-[10px] font-black text-white">
                                VIEW OPTIONS ▼
                              </span>
                            </button>
                          ) : (
                            <>
                              <div className="mb-2 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => setComboItOpen(false)}
                                  className="rounded-full border border-black/15 bg-white px-3 py-1.5 text-[10px] font-black text-gray-800 shadow-sm"
                                >
                                  CLOSE COMBO ▲
                                </button>
                              </div>

                              {comboDescription ? (
                                <p className="mb-2 rounded-xl bg-white/80 px-3 py-2 text-xs font-black leading-5 text-red-600">
                                  {comboDescription}
                                </p>
                              ) : null}

                              <div className="[&_span.shrink-0]:!font-black [&_span.shrink-0]:!text-[#7BAFD4] [&_span.shrink-0]:!opacity-100">
                                <MenuOptionGroup
                                  group={group}
                                  groupIndex={originalIndex}
                                  quantities={
                                    safeSelections[gKey] || {}
                                  }
                                  onSetQuantity={(
                                    optionIndex,
                                    quantity,
                                  ) =>
                                    setOptionQuantity(
                                      originalIndex,
                                      optionIndex,
                                      quantity,
                                    )
                                  }
                                  renderAfterOption={(optionIndex) =>
                                    renderChildGroupsForOption(
                                      group,
                                      originalIndex,
                                      optionIndex,
                                    )
                                  }
                                />
                              </div>

                            </>
                          )}
                        </div>
                      );
                    }

                    // REQUIRED와 기타 OPTION 그룹은 기존 방식 그대로 항상 펼쳐서 표시
                    return (
                      <div key={gKey}>
                        {groupDescription ? (
                          <p className="mb-2 rounded-xl bg-black/[0.035] px-3 py-2 text-xs font-bold leading-5 opacity-75">
                            {groupDescription}
                          </p>
                        ) : null}

                        <div className="[&_span.shrink-0]:!font-black [&_span.shrink-0]:!text-[#7BAFD4] [&_span.shrink-0]:!opacity-100">
                          <MenuOptionGroup
                            group={group}
                            groupIndex={originalIndex}
                            quantities={
                              safeSelections[gKey] || {}
                            }
                            onSetQuantity={(
                              optionIndex,
                              quantity,
                            ) =>
                              setOptionQuantity(
                                originalIndex,
                                optionIndex,
                                quantity,
                              )
                            }
                            renderAfterOption={(optionIndex) =>
                              renderChildGroupsForOption(
                                group,
                                originalIndex,
                                optionIndex,
                              )
                            }
                          />
                        </div>

                      </div>
                    );
                  },
                )}
              </div>
            ) : null}

            {orderEnabled ? (
              <div className={
                  isIPhone
                    ? "mt-3 border-t border-black/10 pt-3"
                    : "mt-5 border-t border-black/10 pt-4"
                }>
                <label className="text-xs font-black uppercase tracking-wide opacity-60">
                  Special Instructions
                </label>

                <textarea
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="Add special instructions"
                  className="mt-2 w-full resize-none rounded-xl border border-black/15 bg-transparent px-3 py-2 text-sm outline-none"
                />
              </div>
            ) : null}

          </div>

          {orderEnabled ? (
          <div
            className={
              isIPhone
                ? "z-30 flex min-h-11 shrink-0 items-stretch border-t border-black/10 bg-white pb-[max(0.25rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.14)]"
                : "z-20 flex min-h-14 shrink-0 items-stretch border-t border-black/10 shadow-[0_-8px_24px_rgba(0,0,0,0.10)]"
            }
            style={{ backgroundColor: "#ffffff", color: "#111827" }}
          >
            <div className="flex shrink-0 items-center border-r border-black/10">
              <button
                type="button"
                onClick={() =>
                  setMenuQuantity((value) =>
                    Math.max(1, value - 1),
                  )
                }
                className={
                  isIPhone
                    ? "flex h-11 w-9 items-center justify-center text-base font-black"
                    : "flex h-14 w-11 items-center justify-center text-lg font-black"
                }
              >
                −
              </button>

              <div className={
                isIPhone
                  ? "flex h-11 min-w-8 items-center justify-center text-sm font-black"
                  : "flex h-14 min-w-9 items-center justify-center text-sm font-black"
              }>
                {menuQuantity}
              </div>

              <button
                type="button"
                onClick={() =>
                  setMenuQuantity((value) =>
                    Math.min(99, value + 1),
                  )
                }
                className={
                  isIPhone
                    ? "flex h-11 w-9 items-center justify-center text-base font-black"
                    : "flex h-14 w-11 items-center justify-center text-lg font-black"
                }
              >
                +
              </button>
            </div>

            <button
              type="button"
              disabled={addButtonDisabled}
              onClick={handleAddToOrder}
              className={`flex min-w-0 flex-1 items-center justify-between text-left font-black transition ${
                isIPhone ? "gap-2 px-3 text-sm" : "gap-3 px-4"
              } ${
                orderingClosed
                  ? "cursor-not-allowed bg-red-600 text-white"
                  : addButtonDisabled
                  ? "cursor-not-allowed bg-gray-400 text-white"
                  : "cursor-pointer bg-green-600 text-white hover:bg-green-700 active:bg-green-800"
              }`}
              title={
                orderingClosed
                  ? orderingClosedReason || "Online ordering is closed."
                  : !orderEnabled
                  ? "Ordering is available only on the Order page."
                  : optionsValid
                    ? "Add the selected item and options to your order"
                    : "Please complete the required option selections"
              }
            >
              <span className="shrink-0">
                {orderingClosed ? "ORDER CLOSED" : "Add to order"}
              </span>

              <span className="min-w-0 text-right">
                <span className="block text-base">
                  ${totalPrice.toFixed(2)}
                </span>

                {optionExtra !== 0 ? (
                  <span className="block text-[10px] font-bold opacity-90">
                    Item ${Number(item.price || 0).toFixed(2)} + Options ${optionExtra.toFixed(2)} × {menuQuantity}
                  </span>
                ) : null}
              </span>
            </button>
          </div>
          ) : null}
        </div>
      </div>

      {originalImageOpen ? (
        <div
          className="fixed inset-0 z-[13000] flex items-center justify-center bg-black/95 p-3 sm:p-6"
          onClick={() =>
            setOriginalImageOpen(false)
          }
        >
          <button
            type="button"
            onClick={() =>
              setOriginalImageOpen(false)
            }
            className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-[13010] flex h-11 w-11 items-center justify-center rounded-full bg-white text-2xl font-black text-black shadow-2xl"
            aria-label="Close enlarged image"
          >
            ×
          </button>

          <img
            src={
              item.image_url ||
              item.thumbnail_url ||
              ""
            }
            alt={`${item.name} enlarged image`}
            draggable={false}
            className="max-h-[92vh] max-w-[94vw] select-none object-contain"
            onClick={(event) =>
              event.stopPropagation()
            }
          />
        </div>
      ) : null}
    </>,
    document.body,
  );
}

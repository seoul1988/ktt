import type { SupabaseClient } from "@supabase/supabase-js";

type Group = { id: number; menu_item_id: number; name: string; is_required: boolean | null; min_select: number | null; receipt_print_order: number | null; is_sub_option_only: boolean | null; sub_option_group_no: number | null };
type Choice = { option_group_id: number; name: string; use_sub_option: boolean | null; sub_option_group_no: number | null };
type Item = { menu_item_id?: number | null; selections?: unknown };
const rank = (key: string) => { const m = /^(\d+):/.exec(key); return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER; };
const nameOf = (key: string) => key.replace(/^\d+:/, "").trim();
const required = (g: Group) => g.is_required === true || Number(g.min_select) > 0 || /[1-9]\d*\s*required/i.test(g.name);
const printOrder = (g?: Group) => g?.receipt_print_order ?? 999;

export function orderedOptionLabels(raw: unknown, groups: Group[] = [], choices: Choice[] = []): string[] {
  let value = raw;
  if (typeof raw === "string") {
    try { value = JSON.parse(raw); } catch { return raw.trim() ? [raw.trim()] : []; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const rows = Object.entries(value).filter(([, v]) => v && typeof v === "object" && !Array.isArray(v)).map(([key, v]) => {
    const group = groups[rank(key)]?.name === nameOf(key) ? groups[rank(key)] : groups.find(g => g.name === nameOf(key));
    const options = Object.entries(v as Record<string, unknown>).sort(([a], [b]) => rank(a) - rank(b)).flatMap(([k, count]) => {
      const qty = Number(count), name = nameOf(k);
      return Number.isFinite(qty) && qty > 0 && name ? [{name, label: qty > 1 ? name + " ×" + qty : name}] : [];
    });
    return { key, group, options };
  }).sort((a,b) => {
    const priority = (g?: Group) => g?.is_sub_option_only ? 2 : g && required(g) ? 0 : 1;
    return priority(a.group) - priority(b.group) || printOrder(a.group) - printOrder(b.group) || rank(a.key) - rank(b.key);
  });
  const labels: string[] = [], used = new Set<string>();
  function append(row: typeof rows[number]) {
    if (used.has(row.key)) return;
    used.add(row.key);
    for (const option of row.options) {
      labels.push(option.label);
      const choice = choices.find(c => c.option_group_id === row.group?.id && c.name === option.name && c.use_sub_option);
      if (choice?.sub_option_group_no) {
        const child = rows.find(r => r.group?.is_sub_option_only && r.group.sub_option_group_no === choice.sub_option_group_no);
        if (child) append(child);
      }
    }
  }
  for (const row of rows) append(row);
  return labels;
}

// Read-only enrichment: leave original selections, prices and payment state intact.
export async function withOrderOptionLabels<T extends Item>(db: SupabaseClient, businessId: number, items: T[]): Promise<(T & {option_labels: string[]})[]> {
  const ids = [...new Set(items.map(i => Number(i.menu_item_id)).filter(id => Number.isSafeInteger(id) && id > 0))];
  const groups: Group[] = [], choices: Choice[] = [];
  try {
    for (let start = 0; start < ids.length; start += 25) {
      const result = await db.from("business_menu_option_groups").select("id,menu_item_id,name,is_required,min_select,receipt_print_order,is_sub_option_only,sub_option_group_no").eq("business_id", businessId).in("menu_item_id", ids.slice(start,start+25)).order("display_order").order("id");
      if (result.error) throw result.error;
      groups.push(...(result.data ?? []));
    }
    const groupIds = groups.map(g => g.id);
    for (let start = 0; start < groupIds.length; start += 100) {
      const result = await db.from("business_menu_option_items").select("option_group_id,name,use_sub_option,sub_option_group_no").eq("business_id", businessId).in("option_group_id",groupIds.slice(start,start+100)).eq("use_sub_option",true);
      if (!result.error) choices.push(...(result.data ?? []));
    }
    if (choices.some(c => c.sub_option_group_no)) {
      const shared = await db.from("menu_option_groups").select("id,name,required,min_select,sub_option_group_no").eq("business_id",businessId).eq("is_sub_option_only",true);
      if (!shared.error) {
        for (const choice of choices) {
          const parent = groups.find(g => g.id === choice.option_group_id);
          if (!parent) continue;
          const child = shared.data?.find(g => Number(g.sub_option_group_no) === Number(choice.sub_option_group_no));
          if (child && !groups.some(g => g.menu_item_id === parent.menu_item_id && g.is_sub_option_only && g.sub_option_group_no === child.sub_option_group_no)) {
            groups.push({id:child.id,menu_item_id:parent.menu_item_id,name:child.name,is_required:child.required,min_select:child.min_select,receipt_print_order:999,is_sub_option_only:true,sub_option_group_no:child.sub_option_group_no});
          }
        }
      }
    }
  } catch (error) { console.warn("ORDER_OPTION_ORDER_LOOKUP", error); }
  return items.map(item => ({...item, option_labels: orderedOptionLabels(item.selections, groups.filter(g => g.menu_item_id === Number(item.menu_item_id)), choices)}));
}

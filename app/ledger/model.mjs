export const kinds = { sale: "매출", purchase: "매입", expense: "지출", opening: "시작 잔액" };
export const accounts = { cash: "현금", bank: "계좌" };
export const channels = ["매장", "그립 라이브", "네이버 스마트스토어", "틱톡 라이브"];
export const categories = ["식비", "유류비", "기타 용품", "포장재", "택배비", "기타"];
export const methods = ["현금", "계좌이체", "카드", "플랫폼 결제", "기타"];
export const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());

export function record(form, kind, id) {
  const get = (name) => String(form.get(name) ?? "").trim();
  const amount = Number(get("amount"));
  const quantity = kind === "sale" || kind === "purchase" ? Number(get("quantity")) : null;
  const date = get("date");
  const item = get("item") || null;
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 999999999999) throw new Error("금액을 원 단위로 입력하세요.");
  if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0 || quantity > 999999999 || !item)) {
    throw new Error("품목과 수량을 확인하세요.");
  }
  if (kind === "purchase" && !get("supplier")) throw new Error("매입처를 입력하세요.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new Error("오늘 또는 이전 날짜를 입력하세요.");
  const pending = get("status") === "pending";
  const account = pending ? null : get("account");
  if (!pending && !Object.hasOwn(accounts, account)) throw new Error("현금 또는 계좌를 선택하세요.");
  return {
    id, kind, date, item, quantity, amount,
    supplier: get("supplier") || null,
    channel: get("channel") || null,
    category: get("category") || null,
    method: kind === "sale" ? get("method") : null,
    settled_on: pending ? null : date,
    account,
  };
}

export function summarize(rows) {
  const balances = { cash: 0, bank: 0 };
  const pending = { sale: 0, purchase: 0 };
  const movements = [];
  for (const row of rows) {
    if (!row.settled_on) {
      pending[row.kind] += Number(row.amount);
      continue;
    }
    const amount = Number(row.amount) * (row.kind === "sale" || row.kind === "opening" ? 1 : -1);
    balances[row.account] += amount;
    movements.push({ ...row, signedAmount: amount });
  }
  movements.sort((a, b) => b.settled_on.localeCompare(a.settled_on) || b.id.localeCompare(a.id));
  return { balances, pending, movements };
}

export function settleLocal(rows, id, date, account) {
  return rows.map(row => row.id === id && !row.settled_on ? { ...row, settled_on: date, account } : row);
}

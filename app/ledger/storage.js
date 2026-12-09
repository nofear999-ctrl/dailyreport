import { settleLocal } from "./model.mjs";

const url = process.env.NEXT_PUBLIC_LEDGER_SUPABASE_URL?.replace(/\/$/, "");
const key = process.env.NEXT_PUBLIC_LEDGER_SUPABASE_PUBLISHABLE_KEY;
export const cloud = Boolean(url && key);
const localKey = "fish-shop-ledger-v1";
const sessionKey = "fish-shop-ledger-session-v1";

export function readSession() {
  return JSON.parse(sessionStorage.getItem(sessionKey) ?? "null");
}

export function clearSession() {
  sessionStorage.removeItem(sessionKey);
}

async function request(path, { token, body, method = "GET", prefer } = {}) {
  const response = await fetch(url + path, {
    method,
    cache: "no-store",
    headers: {
      apikey: key,
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
      ...(prefer && { Prefer: prefer }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = new Error(response.status === 401 ? "로그인 정보를 확인하거나 다시 로그인하세요." : "Supabase 요청을 완료하지 못했습니다. 연결과 장부 설정을 확인하세요.");
    error.status = response.status;
    throw error;
  }
  if (response.status !== 204) return response.json();
}

export async function signIn(email, password) {
  const session = await request("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } });
  sessionStorage.setItem(sessionKey, JSON.stringify(session));
  return session;
}

export async function signOut(session) {
  await request("/auth/v1/logout?scope=local", { method: "POST", token: session.access_token });
}

const table = "/rest/v1/shop_ledger";
const readLocal = () => JSON.parse(localStorage.getItem(localKey) ?? "[]");

export async function load(session) {
  if (!cloud) return readLocal();
  const rows = [];
  const pageSize = 500;
  let cursor = "";
  for (;;) {
    const page = await request(table + "?select=*&order=id.asc&limit=" + pageSize + cursor,
      { token: session.access_token });
    rows.push(...page);
    if (page.length < pageSize) return rows;
    cursor = "&id=gt." + page.at(-1).id;
  }
}

async function writeLocal(change) {
  const write = () => {
    const rows = change(readLocal());
    localStorage.setItem(localKey, JSON.stringify(rows));
    return rows;
  };
  return navigator.locks ? navigator.locks.request(localKey, write) : write();
}

export async function add(session, row) {
  if (!cloud) {
    return writeLocal(rows => {
      if (rows.some(existing => existing.id === row.id)) return rows;
      if (row.kind === "opening" && rows.some(existing => existing.kind === "opening" && existing.account === row.account)) {
        throw new Error("이 항목의 시작 잔액은 이미 등록되었습니다.");
      }
      return [...rows, row];
    });
  }
  await request(table + "?on_conflict=id", { token: session.access_token,
    method: "POST", body: row, prefer: "resolution=ignore-duplicates,return=minimal" });
}

export async function settle(session, id, date, account) {
  if (!cloud) return writeLocal(rows => settleLocal(rows, id, date, account));
  await request(table + "?id=eq." + id + "&settled_on=is.null", {
    token: session.access_token, method: "PATCH", body: { settled_on: date, account }, prefer: "return=minimal",
  });
}

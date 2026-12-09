"use client";

import { useEffect, useId, useRef, useState } from "react";
import { accounts, categories, channels, kinds, methods, record, summarize, today } from "./model.mjs";
import { add, clearSession, cloud, load, readSession, settle, signIn, signOut } from "./storage";
import styles from "./ledger.module.css";

const won = amount => Number(amount).toLocaleString("ko-KR") + "원";

function Select({ label, name, choices, onChange, value }) {
  const labelId = useId();
  return <label><span id={labelId}>{label}</span>
    <select name={name} aria-labelledby={labelId} onChange={onChange} value={value}>
      {Object.entries(choices).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  </label>;
}

const options = values => Object.fromEntries(values.map(value => [value, value]));

function TransactionForm({ kind, task, busy, save, cancel }) {
  const [pending, setPending] = useState(false);
  const [method, setMethod] = useState(methods[0]);
  const date = today();
  const accountChoices = kind === "purchase" ? { cash: "현금" } : accounts;
  const initialAccount = kind === "sale" && method !== "현금" ? { bank: "계좌" } : accountChoices;

  return <form className={styles.form} onSubmit={save}>
    <h2>{task ? (task.kind === "sale" ? "입금 등록" : "외상 지급 등록") : kinds[kind] + " 입력"}</h2>
    <fieldset disabled={busy}>
      <label>{task ? "정산일" : "날짜"}
        <input name="date" type="date" min={task?.date} max={date} defaultValue={date} required />
      </label>
      {task ? <p>{task.item} · {won(task.amount)}</p> : <>
        {kind === "purchase" && <label>매입처<input name="supplier" maxLength={120} required /></label>}
        {(kind === "sale" || kind === "purchase") && <>
          <label>{kind === "sale" ? "상품" : "품목"}<input name="item" maxLength={120} required /></label>
          <label>수량<input name="quantity" type="number" inputMode="decimal" min="0.001" max="999999999" step="0.001" required /></label>
        </>}
        {kind === "sale" && <Select label="채널" name="channel" choices={options(channels)} />}
        {kind === "expense" && <Select label="지출 분류" name="category" choices={options(categories)} />}
        <label>금액 (원)<input name="amount" type="number" inputMode="numeric" min="1" max="999999999999" required /></label>
        {kind === "sale" && <Select label="결제수단" name="method" choices={options(methods)} onChange={event => {
          setMethod(event.target.value);
          if (["카드", "플랫폼 결제"].includes(event.target.value)) setPending(true);
        }} />}
        {kind === "sale" && <Select label="입금 여부" name="status" choices={{ paid: "입금 완료", pending: "미입금" }}
          value={pending ? "pending" : "paid"} onChange={event => setPending(event.target.value === "pending")} />}
        {kind === "purchase" && <Select label="매입 방식" name="status" choices={{ paid: "현금", pending: "외상" }} onChange={event => setPending(event.target.value === "pending")} />}
      </>}
      {(task || !pending) && <Select label={kind === "opening" ? "잔액 항목" : "실제 입출금 항목"} name="account" choices={task ? accounts : initialAccount} />}
      <div className={styles.controls}>
        <button className={styles.primary} type="submit">{busy ? "저장 중…" : "저장"}</button>
        <button type="button" onClick={cancel}>닫기</button>
      </div>
    </fieldset>
  </form>;
}

export default function Ledger() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(null);
  const [rows, setRows] = useState(null);
  const [kind, setKind] = useState(null);
  const [task, setTask] = useState(null);
  const [view, setView] = useState("transactions");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const entryId = useRef(null);
  const formArea = useRef(null);
  const owner = session?.user?.id;

  useEffect(() => {
    if (cloud) {
      const saved = readSession();
      if (saved?.expires_at * 1000 > Date.now()) setSession(saved);
      else clearSession();
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || (cloud && !session)) return;
    let active = true;
    const refreshLocal = () => load(session).then(result => {
      if (active) setRows(result);
    }).catch(() => {
      if (active) setMessage("장부를 불러오지 못했습니다. 새로고침을 눌러 다시 시도하세요.");
    });
    refreshLocal();
    if (!cloud) window.addEventListener("storage", refreshLocal);
    return () => {
      active = false;
      window.removeEventListener("storage", refreshLocal);
    };
  }, [ready, session]);

  function close() {
    setKind(null);
    setTask(null);
    entryId.current = null;
  }

  function open(nextKind, transaction = null) {
    setMessage("");
    setKind(nextKind);
    setTask(transaction);
    entryId.current = null;
  }

  useEffect(() => {
    if (kind) formArea.current?.focus();
  }, [kind, task]);

  async function run(action) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(error.message || "요청을 완료하지 못했습니다.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function login(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    run(async () => {
      setRows(null);
      setSession(await signIn(data.get("email").trim(), data.get("password")));
    });
  }

  function logout() {
    run(async () => {
      try {
        await signOut(session);
      } finally {
        clearSession();
        setSession(null);
        setRows(null);
        close();
      }
    });
  }

  function save(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    run(async () => {
      if (task) {
        const date = data.get("date");
        const account = data.get("account");
        if (date < task.date || date > today() || !Object.hasOwn(accounts, account)) throw new Error("정산일과 입출금 항목을 확인하세요.");
        const saved = await settle(session, task.id, date, account);
        close();
        if (saved) setRows(saved);
      } else {
        entryId.current ??= crypto.randomUUID();
        const saved = await add(session, record(data, kind, entryId.current));
        close();
        if (saved) setRows(saved);
      }
      if (cloud) {
        try {
          setRows(await load(session));
        } catch {
          setMessage("저장했습니다. 최신 잔액과 거래를 보려면 새로고침을 눌러 주세요.");
          return;
        }
      }
      setMessage(task ? "정산을 반영했습니다." : "저장했습니다.");
    });
  }

  const { balances, pending, movements } = summarize(rows ?? []);
  const transactions = (rows ?? []).filter(row => row.kind !== "opening")
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

  return <main className={styles.shell}>
    <div className={styles.masthead}>
      <div><p>죽은척하는생선가게</p><h1>가게 장부</h1></div>
      {owner && <button type="button" onClick={logout} disabled={busy}>로그아웃</button>}
    </div>
    {message && <p className={styles.message} role="status">{message}</p>}
    {!ready ? <p>장부를 준비하는 중입니다.</p> : cloud && !session ?
      <form className={styles.form} onSubmit={login}>
        <h2>대표 계정 로그인</h2>
        <fieldset disabled={busy}>
          <label>이메일<input name="email" type="email" autoComplete="username" required /></label>
          <label>비밀번호<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className={styles.primary}>로그인</button>
        </fieldset>
      </form> : <>
        <div className={styles.toolbar}>
          <p>{cloud ? "Supabase 장부" : "로컬 연습 모드 · 이 브라우저에 저장"}</p>
          <button type="button" onClick={() => run(async () => setRows(await load(session)))} disabled={busy}>새로고침</button>
        </div>
        <div className={styles.actions}>
          {["sale", "purchase", "expense"].map(type => <button type="button" key={type} disabled={busy || !rows} onClick={() => open(type)}>
            {kinds[type]} 입력 <span aria-hidden="true">＋</span>
          </button>)}
        </div>
        <div ref={formArea} tabIndex={-1} className={styles.formArea}>
          {kind && <TransactionForm key={task?.id ?? kind} kind={kind} task={task} busy={busy} save={save} cancel={close} />}
        </div>
        {rows && <>
          <div className={styles.balances}>
            <div><span>현금 잔액</span><strong>{won(balances.cash)}</strong></div>
            <div><span>계좌 잔액</span><strong>{won(balances.bank)}</strong></div>
            <div><span>미입금 매출</span><strong>{won(pending.sale)}</strong></div>
            <div><span>외상 매입</span><strong>{won(pending.purchase)}</strong></div>
          </div>
          <div className={styles.toolbar}>
            <div className={styles.controls} aria-label="장부 보기">
              <button aria-pressed={view === "transactions"} onClick={() => setView("transactions")}>거래 내역</button>
              <button aria-pressed={view === "cashbook"} onClick={() => setView("cashbook")}>금전출납부</button>
            </div>
            <button type="button" disabled={busy} onClick={() => open("opening")}>시작 잔액 입력</button>
          </div>
          {view === "transactions" ? <ul className={styles.list} aria-label="거래 내역">
            {transactions.length === 0 && <li>등록된 거래가 없습니다.</li>}
            {transactions.map(row => <li key={row.id}>
              <div>
                <strong>{kinds[row.kind]} · {row.item ?? row.category}</strong>
                <p>{[row.date, row.quantity !== null && ("수량 " + row.quantity), row.supplier, row.channel, row.method,
                  row.settled_on ? row.settled_on + " " + accounts[row.account] + " 정산" : row.kind === "sale" ? "미입금" : "외상"].filter(Boolean).join(" · ")}</p>
              </div>
              <div className={styles.rowAmount}>
                <strong>{won(row.amount)}</strong>
                {!row.settled_on && <button disabled={busy} onClick={() => open(row.kind, row)}>{row.kind === "sale" ? "입금 등록" : "지급 등록"}</button>}
              </div>
            </li>)}
          </ul> : <ul className={styles.list} aria-label="금전출납부">
            {movements.length === 0 && <li>등록된 입출금이 없습니다.</li>}
            {movements.map(row => <li key={row.id}>
              <div><strong>{kinds[row.kind]}{(row.item || row.category) && " · " + (row.item || row.category)}</strong>
                <p>{row.settled_on} · {accounts[row.account]}{row.kind !== "opening" && (row.signedAmount > 0 ? " 입금" : " 출금")}</p>
              </div>
              <strong className={row.signedAmount < 0 ? styles.debit : styles.credit}>
                {row.signedAmount > 0 ? "+" : "−"}{won(Math.abs(row.signedAmount))}
              </strong>
            </li>)}
          </ul>}
        </>}
      </>}
  </main>;
}

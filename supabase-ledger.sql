begin;

create table public.shop_ledger (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('sale', 'purchase', 'expense', 'opening')),
  date date not null,
  item text check (char_length(btrim(item)) between 1 and 120),
  supplier text check (char_length(btrim(supplier)) between 1 and 120),
  quantity numeric(12,3) check (quantity > 0 and quantity <= 999999999),
  amount bigint not null check (amount between 1 and 999999999999),
  method text check (method in ('현금', '계좌이체', '카드', '플랫폼 결제', '기타')),
  channel text check (channel in ('매장', '그립 라이브', '네이버 스마트스토어', '틱톡 라이브')),
  category text check (category in ('식비', '유류비', '기타 용품', '포장재', '택배비', '기타')),
  settled_on date,
  account text check (account in ('cash', 'bank')),
  check ((settled_on is null) = (account is null)),
  check (settled_on >= date),
  check (kind in ('sale', 'purchase') or settled_on = date and settled_on is not null),
  check ((kind in ('sale', 'purchase')) = (item is not null)),
  check ((kind in ('sale', 'purchase')) = (quantity is not null)),
  check ((kind = 'sale') = (method is not null)),
  check ((kind = 'sale') = (channel is not null)),
  check ((kind = 'purchase') = (supplier is not null)),
  check ((kind = 'expense') = (category is not null))
);

create index shop_ledger_owner on public.shop_ledger (user_id, id);
create unique index shop_ledger_one_opening_per_account
  on public.shop_ledger (user_id, account) where kind = 'opening';

alter table public.shop_ledger enable row level security;
revoke all on public.shop_ledger from public, anon, authenticated;
grant select, insert on public.shop_ledger to authenticated;
grant update (settled_on, account) on public.shop_ledger to authenticated;

create policy shop_ledger_read_own on public.shop_ledger for select to authenticated
  using ((select auth.uid()) = user_id);
create policy shop_ledger_add_own on public.shop_ledger for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy shop_ledger_settle_once on public.shop_ledger for update to authenticated
  using ((select auth.uid()) = user_id and settled_on is null)
  with check ((select auth.uid()) = user_id and settled_on is not null);

commit;

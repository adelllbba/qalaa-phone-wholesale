-- ============================================================
-- قلعة فون — مخطط Supabase (البناء المحصّن: المراحل 1-5 + إصلاحات المراجعة)
-- النظير المحلي: src/db/dexie.ts — نفس الحقول والعقد.
-- sync_status: synced | pending | deleted (الحذف = tombstone، لا مسح فعلي)
--
-- التحصين الأمني وتصحيح المزامنة:
-- 1) server_updated_at: طابع الخادم الحقيقي لماء المزامنة — يمنع أخطاء ساعة الجهاز.
-- 2) stock_moves: دفتر حركات المخزون الإلحاقي — يمنع ضياع خصومات الأجهزة المتعددة.
-- 3) audit_logs: سجل تدقيق غير قابل للتعديل لكل حذف أو تعديل حساس.
-- 4) RLS صارمة: المساعد لا يقرأ الموردين/المشتريات ولا يحدّث/يحذف المبيعات والدفعات.
-- ============================================================

create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  full_name         text    not null default '',
  role              text    not null default 'assistant' check (role in ('admin', 'assistant')),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text    not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.categories (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.suppliers (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  phone             text not null default '',
  notes             text not null default '',
  total_balance     numeric(14, 2) not null default 0,
  opening_balance   numeric(14, 2) not null default 0,
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.clients (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  shop_name         text not null default '',
  phone             text not null default '',
  whatsapp          text not null default '',
  credit_limit      numeric(14, 2) not null default 0,
  total_debt        numeric(14, 2) not null default 0,
  opening_balance   numeric(14, 2) not null default 0,
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.products (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  sku               text not null default '',
  category_id       uuid references public.categories (id) on delete set null,
  supplier_id       uuid references public.suppliers (id) on delete set null,
  specs             jsonb not null default '{}'::jsonb,
  cost_price        numeric(14, 2) not null default 0 check (cost_price >= 0),
  wholesale_price   numeric(14, 2) not null default 0 check (wholesale_price >= 0),
  min_price         numeric(14, 2) not null default 0 check (min_price >= 0),
  stock_qty         numeric(14, 3) not null default 0 check (stock_qty >= 0),
  units_per_carton  integer not null default 1 check (units_per_carton > 0),
  min_stock_alert   numeric(14, 3) not null default 0,
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.sales (
  id                uuid primary key default gen_random_uuid(),
  invoice_number    text not null,
  client_id         uuid references public.clients (id) on delete set null,
  client_name       text not null default '',
  items             jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  subtotal          numeric(14, 2) not null default 0,
  discount          numeric(14, 2) not null default 0 check (discount >= 0),
  total             numeric(14, 2) not null default 0 check (total >= 0),
  paid_amount       numeric(14, 2) not null default 0 check (paid_amount >= 0),
  remaining_amount  numeric(14, 2) not null default 0,
  profit            numeric(14, 2) not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.payments (
  id                uuid primary key default gen_random_uuid(),
  entity_type       text not null check (entity_type in ('client', 'supplier')),
  entity_id         uuid not null,
  amount            numeric(14, 2) not null default 0 check (amount > 0),
  note              text not null default '',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.purchases (
  id                uuid primary key default gen_random_uuid(),
  supplier_id       uuid references public.suppliers (id) on delete set null,
  items             jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  total             numeric(14, 2) not null default 0 check (total >= 0),
  paid_amount       numeric(14, 2) not null default 0 check (paid_amount >= 0),
  remaining_amount  numeric(14, 2) not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.stock_moves (
  id                uuid primary key default gen_random_uuid(),
  product_id        uuid not null references public.products (id) on delete cascade,
  delta             numeric(14, 3) not null,
  reason            text not null check (reason in ('opening', 'purchase', 'sale', 'adjust', 'sale_reversal', 'purchase_reversal')),
  ref_id            uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.audit_logs (
  id                uuid primary key default gen_random_uuid(),
  actor_id          text not null,
  actor_role        text not null check (actor_role in ('admin', 'assistant')),
  action            text not null,
  entity_type       text not null,
  entity_id         text not null,
  details           jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  server_updated_at timestamptz not null default now(),
  sync_status       text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

-- ------------------------------------------------------------
-- الفهارس
-- ------------------------------------------------------------

create index if not exists idx_products_category   on public.products (category_id);
create index if not exists idx_products_supplier   on public.products (supplier_id);
create index if not exists idx_products_sync       on public.products (sync_status) where sync_status <> 'synced';
create index if not exists idx_sales_client        on public.sales (client_id);
create index if not exists idx_sales_created_desc  on public.sales (created_at desc);
create index if not exists idx_sales_sync          on public.sales (sync_status) where sync_status <> 'synced';
create unique index if not exists uq_sales_invoice_active
  on public.sales (invoice_number) where sync_status <> 'deleted';
create index if not exists idx_payments_entity     on public.payments (entity_type, entity_id);
create index if not exists idx_payments_created    on public.payments (created_at desc);
create index if not exists idx_purchases_supplier  on public.purchases (supplier_id);
create index if not exists idx_purchases_created   on public.purchases (created_at desc);
create index if not exists idx_stock_moves_prod    on public.stock_moves (product_id);
create index if not exists idx_audit_logs_created  on public.audit_logs (created_at desc);

-- ------------------------------------------------------------
-- server_updated_at — طابع الخادم الحقيقي غير القابل للتلاعب بساعة الجهاز
-- ------------------------------------------------------------

create or replace function public.set_server_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.server_updated_at := now();
  if new.updated_at is null then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'categories', 'suppliers', 'clients', 'products', 'sales', 'payments', 'purchases', 'stock_moves', 'audit_logs']
  loop
    execute format('alter table public.%I add column if not exists server_updated_at timestamptz not null default now()', t);
    execute format('drop trigger if exists trg_%s_updated_at on public.%I', t, t);
    execute format('drop trigger if exists trg_%s_server_ts on public.%I', t, t);
    execute format(
      'create trigger trg_%s_server_ts before insert or update on public.%I
       for each row execute function public.set_server_updated_at()', t, t);
    execute format('create index if not exists idx_%s_server_ts on public.%I (server_updated_at)', t, t);
  end loop;
end $$;

-- ------------------------------------------------------------
-- profiles — إنشاء غير مفعّل عند التسجيل + حارس الصلاحيات
-- ------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role, is_active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'assistant',
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.role, new.is_active) is distinct from (old.role, old.is_active)
     and not public.is_admin() then
    raise exception 'only admins may change role or is_active';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_guard on public.profiles;
create trigger trg_profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_role();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active
  );
$$;

create or replace function public.has_active_profile()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active
  );
$$;

-- حارس حذف العملاء: المساعد لا يحذف عميلًا (tombstone للإدمن فقط)
create or replace function public.guard_client_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sync_status = 'deleted' and old.sync_status <> 'deleted' and not public.is_admin() then
    raise exception 'only admins may delete clients';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_clients_delete_guard on public.clients;
create trigger trg_clients_delete_guard before update on public.clients
  for each row execute function public.guard_client_delete();

-- ------------------------------------------------------------
-- RLS الصارمة — عزل صلاحيات المساعد عن المدير في الخادم
-- ------------------------------------------------------------

alter table public.profiles    enable row level security;
alter table public.categories  enable row level security;
alter table public.products    enable row level security;
alter table public.suppliers   enable row level security;
alter table public.clients     enable row level security;
alter table public.sales       enable row level security;
alter table public.payments    enable row level security;
alter table public.purchases   enable row level security;
alter table public.stock_moves enable row level security;
alter table public.audit_logs  enable row level security;

-- profiles
drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self" on public.profiles
  for select to authenticated using (auth.uid() = id or public.is_admin());
drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "profiles_admin_manage" on public.profiles;
create policy "profiles_admin_manage" on public.profiles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- suppliers & purchases: للمدير فقط (قراءة وكتابة وحذفًا)
drop policy if exists "suppliers_admin_only" on public.suppliers;
create policy "suppliers_admin_only" on public.suppliers
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "purchases_admin_only" on public.purchases;
create policy "purchases_admin_only" on public.purchases
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- categories & products: الكل يقرأ، الإدمن فقط ينشئ/يعدل/يحذف
drop policy if exists "categories_read" on public.categories;
drop policy if exists "categories_rw" on public.categories;
create policy "categories_read" on public.categories
  for select to authenticated using (public.has_active_profile());
drop policy if exists "categories_admin_write" on public.categories;
create policy "categories_admin_write" on public.categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "products_read" on public.products;
drop policy if exists "products_rw" on public.products;
create policy "products_read" on public.products
  for select to authenticated using (public.has_active_profile());
drop policy if exists "products_admin_write" on public.products;
create policy "products_admin_write" on public.products
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- clients: العضو الفعّال يقرأ وينشئ ويحدّث (الحذف محمي بـ trg_clients_delete_guard)
drop policy if exists "clients_rw" on public.clients;
drop policy if exists "clients_read" on public.clients;
create policy "clients_read" on public.clients
  for select to authenticated using (public.has_active_profile());
drop policy if exists "clients_insert" on public.clients;
create policy "clients_insert" on public.clients
  for insert to authenticated with check (public.has_active_profile());
drop policy if exists "clients_update" on public.clients;
create policy "clients_update" on public.clients
  for update to authenticated using (public.has_active_profile()) with check (public.has_active_profile());
drop policy if exists "clients_admin_delete" on public.clients;
create policy "clients_admin_delete" on public.clients
  for delete to authenticated using (public.is_admin());

-- sales & payments: العضو الفعّال يقرأ ويُدرج فقط — التعديل والحذف للمدير فقط
drop policy if exists "sales_rw" on public.sales;
drop policy if exists "sales_read" on public.sales;
create policy "sales_read" on public.sales
  for select to authenticated using (public.has_active_profile());
drop policy if exists "sales_insert" on public.sales;
create policy "sales_insert" on public.sales
  for insert to authenticated with check (public.has_active_profile());
drop policy if exists "sales_admin_modify" on public.sales;
create policy "sales_admin_modify" on public.sales
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "sales_admin_delete" on public.sales;
create policy "sales_admin_delete" on public.sales
  for delete to authenticated using (public.is_admin());

drop policy if exists "payments_rw" on public.payments;
drop policy if exists "payments_read" on public.payments;
create policy "payments_read" on public.payments
  for select to authenticated using (public.has_active_profile());
drop policy if exists "payments_insert" on public.payments;
create policy "payments_insert" on public.payments
  for insert to authenticated with check (public.has_active_profile());
drop policy if exists "payments_admin_modify" on public.payments;
create policy "payments_admin_modify" on public.payments
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "payments_admin_delete" on public.payments;
create policy "payments_admin_delete" on public.payments
  for delete to authenticated using (public.is_admin());

drop policy if exists "suppliers_rw" on public.suppliers;
drop policy if exists "purchases_rw" on public.purchases;

-- stock_moves: العضو الفعّال يقرأ ويُدرج حركات البيع — التعديل والحذف للمدير فقط
drop policy if exists "stock_moves_read" on public.stock_moves;
create policy "stock_moves_read" on public.stock_moves
  for select to authenticated using (public.has_active_profile());
drop policy if exists "stock_moves_insert" on public.stock_moves;
create policy "stock_moves_insert" on public.stock_moves
  for insert to authenticated with check (public.has_active_profile());
drop policy if exists "stock_moves_admin_modify" on public.stock_moves;
create policy "stock_moves_admin_modify" on public.stock_moves
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "stock_moves_admin_delete" on public.stock_moves;
create policy "stock_moves_admin_delete" on public.stock_moves
  for delete to authenticated using (public.is_admin());

-- audit_logs: إلحاقي غير قابل للتعديل — يدرج الكل ويقرأ الإدمن فقط
drop policy if exists "audit_logs_admin_read" on public.audit_logs;
create policy "audit_logs_admin_read" on public.audit_logs
  for select to authenticated using (public.is_admin());
drop policy if exists "audit_logs_insert" on public.audit_logs;
create policy "audit_logs_insert" on public.audit_logs
  for insert to authenticated with check (public.has_active_profile());

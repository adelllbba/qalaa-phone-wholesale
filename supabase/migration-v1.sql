-- ============================================================
-- ترحيل qalaa-fone السحابي إلى مخطط قلعة فون المحصّن (2026-11-21)
-- غير مدمِّر: جداول المتجر القديمة تُؤرشف بالتسمية *_legacy_v5
-- ============================================================

alter table if exists public.categories rename to categories_legacy_v5;
alter table if exists public.products rename to products_legacy_v5;
alter table if exists public.payments rename to payments_legacy_v5;

alter table if exists public.sales add column if not exists client_name text not null default '';

-- ============ المخطط المحصّن الكامل ============
-- ============================================================
-- قلعة فون — مخطط Supabase (البناء الكامل: المراحل 1-5)
-- النظير المحلي: src/db/dexie.ts — نفس الحقول والعقد.
-- sync_status: synced | pending | deleted (الحذف = tombstone، لا مسح فعلي)
--
-- التحصين الأمني (مراجعة ما قبل النشر):
-- 1) has_active_profile(): أي مستخدم مصادق بلا ملف فعّال = صفر صلاحيات.
-- 2) التسجيل الذاتي ينشئ حسابًا غير مفعّل — التفعيل بيد المسؤول.
-- 3) حارس منع الترقية الذاتية + محفّز إنشاء الملف الشخصي.
-- ============================================================

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text    not null default '',
  role        text    not null default 'assistant' check (role in ('admin', 'assistant')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sync_status text    not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  updated_at  timestamptz not null default now(),
  sync_status text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  phone           text not null default '',
  notes           text not null default '',
  total_balance   numeric(14, 2) not null default 0,
  opening_balance numeric(14, 2) not null default 0,
  updated_at      timestamptz not null default now(),
  sync_status     text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.clients (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  shop_name       text not null default '',
  phone           text not null default '',
  whatsapp        text not null default '',
  credit_limit    numeric(14, 2) not null default 0,
  total_debt      numeric(14, 2) not null default 0,
  opening_balance numeric(14, 2) not null default 0,
  updated_at      timestamptz not null default now(),
  sync_status     text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.products (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  sku              text not null default '',
  category_id      uuid references public.categories (id) on delete set null,
  supplier_id      uuid references public.suppliers (id) on delete set null,
  specs            jsonb not null default '{}'::jsonb,
  cost_price       numeric(14, 2) not null default 0 check (cost_price >= 0),
  wholesale_price  numeric(14, 2) not null default 0 check (wholesale_price >= 0),
  min_price        numeric(14, 2) not null default 0 check (min_price >= 0),
  stock_qty        numeric(14, 3) not null default 0 check (stock_qty >= 0),
  units_per_carton integer not null default 1 check (units_per_carton > 0),
  min_stock_alert  numeric(14, 3) not null default 0,
  updated_at       timestamptz not null default now(),
  sync_status      text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.sales (
  id               uuid primary key default gen_random_uuid(),
  invoice_number   text not null,
  client_id        uuid references public.clients (id) on delete set null,
  -- اسم عميل نقدي مُدخل يدويًا عند البيع دون تسجيل
  client_name      text not null default '',
  items            jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  subtotal         numeric(14, 2) not null default 0,
  discount         numeric(14, 2) not null default 0 check (discount >= 0),
  total            numeric(14, 2) not null default 0 check (total >= 0),
  paid_amount      numeric(14, 2) not null default 0 check (paid_amount >= 0),
  remaining_amount numeric(14, 2) not null default 0,
  profit           numeric(14, 2) not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  sync_status      text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('client', 'supplier')),
  entity_id   uuid not null,
  amount      numeric(14, 2) not null default 0 check (amount > 0),
  note        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sync_status text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

create table if not exists public.purchases (
  id               uuid primary key default gen_random_uuid(),
  supplier_id      uuid references public.suppliers (id) on delete set null,
  items            jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  total            numeric(14, 2) not null default 0 check (total >= 0),
  paid_amount      numeric(14, 2) not null default 0 check (paid_amount >= 0),
  remaining_amount numeric(14, 2) not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  sync_status      text not null default 'pending'
    check (sync_status in ('synced', 'pending', 'deleted'))
);

-- ------------------------------------------------------------
-- الفهارس
-- ------------------------------------------------------------

create index if not exists idx_products_category  on public.products (category_id);
create index if not exists idx_products_supplier  on public.products (supplier_id);
create index if not exists idx_products_sync      on public.products (sync_status) where sync_status <> 'synced';
create index if not exists idx_sales_client       on public.sales (client_id);
create index if not exists idx_sales_created_desc on public.sales (created_at desc);
create index if not exists idx_sales_sync         on public.sales (sync_status) where sync_status <> 'synced';
-- فريد جزئي: رقم الفاتورة فريد بين الحيّة فقط — tombstones لا تعرقض المزامنة
create unique index if not exists uq_sales_invoice_active
  on public.sales (invoice_number) where sync_status <> 'deleted';
create index if not exists idx_payments_entity  on public.payments (entity_type, entity_id);
create index if not exists idx_payments_created on public.payments (created_at desc);
create index if not exists idx_purchases_supplier on public.purchases (supplier_id);
create index if not exists idx_purchases_created  on public.purchases (created_at desc);

-- ------------------------------------------------------------
-- updated_at — حارس لا يدهس طابع العميل أثناء المزامنة
-- ------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  if new.updated_at is not distinct from old.updated_at then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'categories', 'suppliers', 'clients', 'products', 'sales', 'payments', 'purchases']
  loop
    execute format('drop trigger if exists trg_%s_updated_at on public.%I', t, t);
    execute format(
      'create trigger trg_%s_updated_at before update on public.%I
       for each row execute function public.set_updated_at()', t, t);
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
    false -- التفعيل بيد المسؤول (بوابة أمنية: لا وصول ذاتي للجداول المالية)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- حارس الترقية الذاتية: تغيير role/is_active للإدمن فقط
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

-- security definer لتفادي التكرار اللانهائي في سياسات profiles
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

-- بوابة العضو الفعّال: أي مستخدم مصادق بلا ملف فعّال = صفر صلاحيات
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

-- ------------------------------------------------------------
-- RLS — مستأجر وحيد (محل واحد لكل مشروع Supabase)
-- ------------------------------------------------------------

alter table public.profiles   enable row level security;
alter table public.categories enable row level security;
alter table public.products   enable row level security;
alter table public.suppliers  enable row level security;
alter table public.clients    enable row level security;
alter table public.sales      enable row level security;
alter table public.payments   enable row level security;
alter table public.purchases  enable row level security;

-- الملف الشخصي: يرى نفسه، والمدير يدير الكل
create policy "profiles_select_self" on public.profiles
  for select to authenticated using (auth.uid() = id or public.is_admin());
create policy "profiles_update_self" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_admin_manage" on public.profiles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- تنظيف سياسات قديمة إن وُجدت
drop policy if exists "profiles_select_self" on public.profiles;
drop policy if exists "profiles_update_self" on public.profiles;
drop policy if exists "profiles_admin_manage" on public.profiles;
drop policy if exists "categories_rw" on public.categories;
drop policy if exists "products_rw" on public.products;
drop policy if exists "suppliers_rw" on public.suppliers;
drop policy if exists "clients_rw" on public.clients;
drop policy if exists "sales_rw" on public.sales;
drop policy if exists "payments_rw" on public.payments;
drop policy if exists "purchases_rw" on public.purchases;

-- جداول العمل: للعضو الفعّال فقط داخل المستأجر الواحد — التفعيل بيد المسؤول
create policy "categories_rw" on public.categories
  for all to authenticated using (public.has_active_profile()) with check (public.has_active_profile());
create policy "products_rw" on public.products
  for all to authenticated using (public.has_active_profile()) with check (public.has_active_profile());
create policy "suppliers_rw" on public.suppliers
  for all to authenticated using (public.has_active_profile()) with check (public.has_active_profile());
create policy "clients_rw" on public.clients
  for all to authenticated using (public.has_active_profile()) with check (public.has_active_profile());
create policy "sales_rw" on public.sales
  for all to authenticated using (public.has_active_profile()) with check (public.has_active_profile());
create policy "payments_rw" on public.payments
  for all to authenticated using (public.has_active_profile()) with check (public.has_active_profile());
create policy "purchases_rw" on public.purchases
  for all to authenticated using (public.has_active_profile()) with check (public.has_active_profile());


-- ============ حذف سياسات قديمة متعارضة ثم إعادة ============

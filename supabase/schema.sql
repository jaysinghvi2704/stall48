-- ============================================================================
-- PUSHP BAAL MELA 6.0 FOOD STALL ORDERING SYSTEM — SUPABASE SCHEMA & RLS
-- Run this complete script in your Supabase Project -> SQL Editor
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. MENU ITEMS TABLE (Authoritative prices controlled server-side/admin-only)
create table if not exists public.menu_items (
  id text primary key,
  name text not null,
  description text not null,
  price integer not null check (price > 0),
  category text not null check (category in ('Snacks & Desserts', 'Coffee & Cocoa', 'Mojito Coolers')),
  image_url text,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Seed exact 11 Pushp Baal Mela 6.0 menu items
insert into public.menu_items (id, name, description, price, category, image_url, is_available, sort_order)
values
  ('brownie-ice-cream', 'Brownie with Ice Cream', 'Warm fudgy chocolate brownie topped with creamy vanilla ice cream and rich fudge drizzle.', 69, 'Snacks & Desserts', '/src/assets/images/menu_brownie_ice_cream_1797440238683.jpg', true, 1),
  ('khakra-pizza', 'Khakra Pizza', 'Crispy roasted khakra loaded with melted mozzarella, sweet corn, bell peppers, and Italian herbs.', 49, 'Snacks & Desserts', '/src/assets/images/menu_khakra_pizza_1797440240162.jpg', true, 2),
  ('nachos-salsa-cheese', 'Nachos with Salsa and Cheese Dip', 'Crunchy golden tortilla chips served with tangy fresh tomato salsa and warm cheddar cheese dip.', 59, 'Snacks & Desserts', '/src/assets/images/menu_nachos_salsa_cheese_1797440240016.jpg', true, 3),
  ('hot-coffee', 'Hot Coffee', 'Freshly brewed aromatic milk coffee whisked to a warm, velvety froth.', 49, 'Coffee & Cocoa', null, true, 4),
  ('cold-coffee', 'Cold Coffee', 'Chilled, thick, and frothy blended iced coffee dusted with dark cocoa.', 49, 'Coffee & Cocoa', '/src/assets/images/menu_cold_coffee_1797440238946.jpg', true, 5),
  ('hot-cocoa', 'Hot Cocoa', 'Rich molten dark chocolate whisked into steamed milk with cocoa shavings.', 49, 'Coffee & Cocoa', '/src/assets/images/menu_hot_cocoa_1797440235886.jpg', true, 6),
  ('cold-cocoa', 'Cold Cocoa', 'Velvety chilled chocolate milk shake served ice-cold for chocolate lovers.', 49, 'Coffee & Cocoa', null, true, 7),
  ('mint-mojito-soda', 'Mint Mojito (Soda)', 'Freshly muddled mint leaves, zesty lime, and sparkling club soda over crushed ice.', 39, 'Mojito Coolers', '/src/assets/images/menu_mint_mojito_1797440239364.jpg', true, 8),
  ('lemon-mojito-soda', 'Lemon Mojito (Soda)', 'Crisp, tangy freshly squeezed lemon spritzer topped with chilled sparkling soda.', 39, 'Mojito Coolers', null, true, 9),
  ('mint-mojito-sprite', 'Mint Mojito (Sprite)', 'Cool garden mint and lime muddled into sweet, fizzy chilled Sprite.', 49, 'Mojito Coolers', null, true, 10),
  ('lemon-mojito-sprite', 'Lemon Mojito (Sprite)', 'Zesty carnival lemon cooler topped with crisp Sprite fizz over ice.', 49, 'Mojito Coolers', null, true, 11)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  price = excluded.price,
  category = excluded.category,
  sort_order = excluded.sort_order;

-- 2. ATOMIC ORDER COUNTER TABLE (Never accessible to public clients)
create table if not exists public.order_counters (
  id text primary key,
  last_number integer not null default 0
);

insert into public.order_counters (id, last_number)
values ('pbm', 0)
on conflict (id) do nothing;

-- 3. ADMIN USERS ALLOWLIST TABLE
create table if not exists public.admin_users (
  email text primary key,
  created_at timestamptz not null default now()
);

-- 4. ORDERS TABLE
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  seq_number integer not null unique,
  order_number text not null unique,
  customer_name text not null,
  customer_mobile text not null,
  items jsonb not null,
  total_amount integer not null check (total_amount > 0),
  order_source text not null check (order_source in ('QR', 'Counter')),
  payment_method text not null default 'Not Selected' check (payment_method in ('Cash', 'UPI', 'Not Selected')),
  payment_status text not null default 'Pending' check (payment_status in ('Pending', 'Paid')),
  acknowledged boolean not null default false,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_created_at on public.orders (created_at desc);
create index if not exists idx_orders_payment_status on public.orders (payment_status);

-- 5. ATOMIC TRUSTED ORDER PLACEMENT FUNCTION
create or replace function public.place_stall_order(
  p_customer_name text,
  p_customer_mobile text,
  p_items jsonb,
  p_order_source text default 'QR',
  p_payment_method text default 'Not Selected',
  p_payment_status text default 'Pending',
  p_idempotency_key text default null,
  p_is_admin boolean default false
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.orders;
  v_seq integer;
  v_order_num text;
  v_item jsonb;
  v_menu public.menu_items;
  v_qty integer;
  v_total integer := 0;
  v_clean_items jsonb := '[]'::jsonb;
  v_new_order public.orders;
  v_source text;
  v_method text;
  v_status text;
begin
  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing from public.orders where idempotency_key = p_idempotency_key limit 1;
    if found then
      return v_existing;
    end if;
  end if;

  if p_customer_name is null or length(trim(p_customer_name)) < 2 or length(trim(p_customer_name)) > 60 then
    raise exception 'Invalid customer name';
  end if;

  if not p_is_admin then
    if p_customer_mobile is null or p_customer_mobile !~ '^[6-9][0-9]{9}$' then
      raise exception 'Invalid 10-digit Indian mobile number';
    end if;
    v_source := 'QR';
    v_method := 'Not Selected';
    v_status := 'Pending';
  else
    if p_customer_mobile is not null and length(trim(p_customer_mobile)) > 0 and p_customer_mobile !~ '^[6-9][0-9]{9}$' then
      raise exception 'Invalid 10-digit Indian mobile number';
    end if;
    v_source := case when p_order_source in ('QR', 'Counter') then p_order_source else 'Counter' end;
    v_method := case when p_payment_method in ('Cash', 'UPI', 'Not Selected') then p_payment_method else 'Not Selected' end;
    v_status := case when p_payment_status in ('Pending', 'Paid') then p_payment_status else 'Pending' end;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    if v_qty < 1 or v_qty > 50 then
      raise exception 'Invalid item quantity';
    end if;

    select * into v_menu from public.menu_items where id = (v_item->>'itemId') and is_available = true;
    if not found then
      raise exception 'Menu item not found or unavailable: %', coalesce(v_item->>'itemId', 'unknown');
    end if;

    v_total := v_total + (v_menu.price * v_qty);
    v_clean_items := v_clean_items || jsonb_build_object(
      'itemId', v_menu.id,
      'name', v_menu.name,
      'price', v_menu.price,
      'quantity', v_qty,
      'lineTotal', v_menu.price * v_qty
    );
  end loop;

  update public.order_counters
  set last_number = last_number + 1
  where id = 'pbm'
  returning last_number into v_seq;

  v_order_num := 'PBM-' || lpad(v_seq::text, 3, '0');

  insert into public.orders (
    seq_number,
    order_number,
    customer_name,
    customer_mobile,
    items,
    total_amount,
    order_source,
    payment_method,
    payment_status,
    acknowledged,
    idempotency_key
  ) values (
    v_seq,
    v_order_num,
    trim(p_customer_name),
    coalesce(nullif(trim(p_customer_mobile), ''), 'Walk-in'),
    v_clean_items,
    v_total,
    v_source,
    v_method,
    v_status,
    case when v_source = 'Counter' then true else false end,
    nullif(trim(p_idempotency_key), '')
  )
  returning * into v_new_order;

  return v_new_order;
end;
$$;

-- 6. ROW LEVEL SECURITY (RLS)
alter table public.menu_items enable row level security;
alter table public.order_counters enable row level security;
alter table public.admin_users enable row level security;
alter table public.orders enable row level security;

create or replace function public.is_stall_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users
    where lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
  );
$$;

-- Menu policies: public can read active menu items; admin can read/update all
drop policy if exists "Public can read active menu" on public.menu_items;
create policy "Public can read active menu" on public.menu_items
  for select using (is_available = true or public.is_stall_admin());

drop policy if exists "Admin can manage menu" on public.menu_items;
create policy "Admin can manage menu" on public.menu_items
  for all using (public.is_stall_admin()) with check (public.is_stall_admin());

-- Orders policies: public CANNOT read/list/update/delete orders; only admin can
drop policy if exists "Admin can read orders" on public.orders;
create policy "Admin can read orders" on public.orders
  for select using (public.is_stall_admin());

drop policy if exists "Admin can update orders" on public.orders;
create policy "Admin can update orders" on public.orders
  for update using (public.is_stall_admin()) with check (public.is_stall_admin());

-- Enable Supabase Realtime on orders
alter publication supabase_realtime add table public.orders;

-- Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';


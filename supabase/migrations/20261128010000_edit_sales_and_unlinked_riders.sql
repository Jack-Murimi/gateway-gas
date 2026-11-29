-- Enable Admin/Director editing of existing POS/sale records (with atomic net stock & M-Pesa reconciliation)
-- and allow creating unlinked rider profiles (before the rider signs up) that can be linked later.

-- 1. Support unlinked rider profiles on public.profiles
alter table public.profiles
  add column if not exists auth_user_id uuid;

update public.profiles
set auth_user_id = id
where auth_user_id is null;

alter table public.profiles
  drop constraint if exists profiles_id_fkey;

create unique index if not exists profiles_auth_user_id_uidx
  on public.profiles(auth_user_id)
  where auth_user_id is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_auth_user_id_fkey'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_auth_user_id_fkey
      foreign key (auth_user_id) references auth.users(id) on delete cascade;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_auth_user_matches_id'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_auth_user_matches_id
      check (auth_user_id is null or auth_user_id = id);
  end if;
end $$;

alter table public.profiles
  alter column email drop not null;

-- Keep auth signup trigger populating auth_user_id, phone, and vehicle_plate
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  insert into public.profiles (
    id, auth_user_id, email, full_name, phone, vehicle_plate, role, approval_status
  )
  values (
    new.id,
    new.id,
    new.email,
    coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''), split_part(coalesce(new.email, ''), '@', 1)),
    nullif(trim(coalesce(new.raw_user_meta_data->>'phone', '')), ''),
    nullif(upper(trim(coalesce(new.raw_user_meta_data->>'vehicle_plate', ''))), ''),
    'pending'::public.user_role,
    'pending'::public.approval_status
  )
  on conflict (id) do update
  set auth_user_id = coalesce(public.profiles.auth_user_id, excluded.auth_user_id),
      email = coalesce(public.profiles.email, excluded.email);
  return new;
end;
$$;

-- 2. RPC: Create an unlinked rider profile (no auth account yet)
create or replace function public.create_unlinked_rider(
  p_full_name text,
  p_phone text default null,
  p_vehicle_plate text default null,
  p_branch_id uuid default null,
  p_national_id text default null,
  p_notes text default null,
  p_email text default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_id uuid := gen_random_uuid();
  v_name text := trim(coalesce(p_full_name, ''));
begin
  if public.current_user_role() not in ('admin', 'director') then
    raise exception 'Only admins or directors can create unlinked riders.';
  end if;

  if v_name = '' then
    raise exception 'Rider full name is required.';
  end if;

  if p_branch_id is not null and not exists (select 1 from public.branches where id = p_branch_id) then
    raise exception 'Selected branch was not found.';
  end if;

  insert into public.profiles (
    id,
    auth_user_id,
    email,
    full_name,
    phone,
    role,
    approval_status,
    vehicle_plate,
    branch_id,
    national_id,
    notes,
    created_at,
    updated_at
  ) values (
    v_id,
    null,
    nullif(trim(coalesce(p_email, '')), ''),
    v_name,
    nullif(trim(coalesce(p_phone, '')), ''),
    'rider'::public.user_role,
    'approved'::public.approval_status,
    nullif(upper(trim(coalesce(p_vehicle_plate, ''))), ''),
    p_branch_id,
    nullif(trim(coalesce(p_national_id, '')), ''),
    nullif(trim(coalesce(p_notes, '')), ''),
    now(),
    now()
  );

  return v_id;
end;
$$;

revoke all on function public.create_unlinked_rider(text, text, text, uuid, text, text, text) from public, anon;
grant execute on function public.create_unlinked_rider(text, text, text, uuid, text, text, text) to authenticated;

-- 3. RPC: Link an unlinked rider profile to a newly created auth-backed profile
create or replace function public.link_rider_account(
  p_unlinked_profile_id uuid,
  p_auth_profile_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_unlinked record;
  v_auth record;
  v_orders_count integer := 0;
  v_bikes_count integer := 0;
  v_expenses_count integer := 0;
  v_merged_notes text;
begin
  if public.current_user_role() not in ('admin', 'director') then
    raise exception 'Only admins or directors can link rider accounts.';
  end if;

  if p_unlinked_profile_id is null or p_auth_profile_id is null then
    raise exception 'Both unlinked rider and login account are required.';
  end if;

  if p_unlinked_profile_id = p_auth_profile_id then
    raise exception 'Cannot link a profile to itself.';
  end if;

  -- Lock both profile rows in deterministic order to avoid deadlocks
  perform 1
  from public.profiles
  where id in (p_unlinked_profile_id, p_auth_profile_id)
  order by id
  for update;

  select * into v_unlinked from public.profiles where id = p_unlinked_profile_id;
  if not found then
    raise exception 'Unlinked rider profile not found.';
  end if;

  select * into v_auth from public.profiles where id = p_auth_profile_id;
  if not found then
    raise exception 'Target login profile not found.';
  end if;

  if v_unlinked.auth_user_id is not null or v_unlinked.role <> 'rider'::public.user_role then
    raise exception 'Source profile must be an unlinked rider without a login account.';
  end if;

  if v_auth.auth_user_id is null then
    raise exception 'Target profile does not have a login account yet.';
  end if;

  if v_auth.approval_status = 'approved'::public.approval_status
     and v_auth.role not in ('rider'::public.user_role, 'pending'::public.user_role) then
    raise exception 'Target account is already approved as % and cannot be overwritten as a rider.', v_auth.role;
  end if;

  -- Migrate orders referencing the placeholder rider
  update public.orders
  set rider_id = case when rider_id = p_unlinked_profile_id then p_auth_profile_id else rider_id end,
      rider_ids = case
        when p_unlinked_profile_id = any(rider_ids) then
          array(
            select distinct x
            from unnest(array_replace(rider_ids, p_unlinked_profile_id, p_auth_profile_id)) as x
            where x is not null
          )
        else rider_ids
      end,
      sales_rep_id = case when sales_rep_id = p_unlinked_profile_id then p_auth_profile_id else sales_rep_id end,
      updated_at = now()
  where rider_id = p_unlinked_profile_id
     or p_unlinked_profile_id = any(rider_ids)
     or sales_rep_id = p_unlinked_profile_id;
  get diagnostics v_orders_count = row_count;

  -- Migrate assigned fleet bikes
  update public.bikes
  set assigned_rider_id = p_auth_profile_id,
      updated_at = now()
  where assigned_rider_id = p_unlinked_profile_id;
  get diagnostics v_bikes_count = row_count;

  -- Migrate operating expenses linked to staff_id
  update public.expenses
  set staff_id = p_auth_profile_id,
      updated_at = now()
  where staff_id = p_unlinked_profile_id;
  get diagnostics v_expenses_count = row_count;

  v_merged_notes := case
    when nullif(trim(coalesce(v_unlinked.notes, '')), '') is not null
     and nullif(trim(coalesce(v_auth.notes, '')), '') is not null
     and trim(v_unlinked.notes) <> trim(v_auth.notes)
      then trim(v_unlinked.notes) || E'\n' || trim(v_auth.notes)
    else coalesce(nullif(trim(coalesce(v_unlinked.notes, '')), ''), nullif(trim(coalesce(v_auth.notes, '')), ''))
  end;

  update public.profiles
  set role = 'rider'::public.user_role,
      approval_status = 'approved'::public.approval_status,
      full_name = coalesce(nullif(trim(coalesce(v_unlinked.full_name, '')), ''), v_auth.full_name),
      phone = coalesce(nullif(trim(coalesce(v_auth.phone, '')), ''), nullif(trim(coalesce(v_unlinked.phone, '')), '')),
      vehicle_plate = coalesce(nullif(trim(coalesce(v_unlinked.vehicle_plate, '')), ''), nullif(trim(coalesce(v_auth.vehicle_plate, '')), '')),
      branch_id = coalesce(v_unlinked.branch_id, v_auth.branch_id),
      national_id = coalesce(nullif(trim(coalesce(v_unlinked.national_id, '')), ''), nullif(trim(coalesce(v_auth.national_id, '')), '')),
      email = coalesce(nullif(trim(coalesce(v_auth.email, '')), ''), nullif(trim(coalesce(v_unlinked.email, '')), '')),
      notes = v_merged_notes,
      updated_at = now()
  where id = p_auth_profile_id;

  delete from public.profiles where id = p_unlinked_profile_id;

  return jsonb_build_object(
    'linked_profile_id', p_auth_profile_id,
    'orders_migrated', v_orders_count,
    'bikes_migrated', v_bikes_count,
    'expenses_migrated', v_expenses_count
  );
end;
$$;

revoke all on function public.link_rider_account(uuid, uuid) from public, anon;
grant execute on function public.link_rider_account(uuid, uuid) to authenticated;

-- 4. RPC: Atomically edit an existing sale record (Admin & Director only)
create or replace function public.update_pos_order(
  p_order_id uuid,
  p_order jsonb,
  p_items jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role public.user_role := public.current_user_role();
  v_order record;
  v_branch_id uuid;
  v_customer_id uuid := nullif(p_order->>'customer_id', '')::uuid;
  v_mpesa_tx_id uuid := nullif(p_order->>'mpesa_transaction_id', '')::uuid;
  v_prev_mpesa record;
  v_mpesa_tx record;
  v_is_walkin boolean;
  v_rider_ids uuid[];
  v_delivery_fee numeric;
  v_new_created_at timestamptz;
  v_receipt_number text;
  v_payment_method public.payment_method;
  v_payment_status public.payment_status;
  v_payment_ref text;
  v_new_delivery_status public.delivery_status;
  v_new_subtotal numeric := 0;
  v_new_affects_stock boolean := false;
  v_old_items_json jsonb := '[]'::jsonb;
  v_item jsonb;
  v_product_id uuid;
  v_product record;
  v_qty integer;
  v_unit_price numeric;
  v_order_type public.order_type;
  v_line_branch_id uuid;
  v_line_cutoff timestamptz;
  v_delta record;
  v_inv record;
  v_branch_name text;
  v_has_stock_delta boolean := false;
begin
  if v_role not in ('admin', 'director') then
    raise exception 'Only admins or directors can edit sale records.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Sale record not found.';
  end if;

  if v_order.delivery_status = 'cancelled'::public.delivery_status then
    raise exception 'Cancelled sales cannot be edited.';
  end if;

  v_branch_id := coalesce(nullif(p_order->>'branch_id', '')::uuid, v_order.branch_id);
  if v_branch_id is null or not exists (
    select 1 from public.branches where id = v_branch_id and (is_active or id = v_order.branch_id)
  ) then
    raise exception 'Select an active branch.';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the sale.';
  end if;

  v_is_walkin := coalesce((p_order->>'is_pos_walkin')::boolean, v_order.is_pos_walkin);
  v_rider_ids := coalesce(
    (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_order->'rider_ids', '[]'::jsonb)) as x),
    '{}'::uuid[]
  );
  v_delivery_fee := greatest(0, coalesce((p_order->>'delivery_fee_kes')::numeric, v_order.delivery_fee_kes, 0));
  v_new_created_at := coalesce(nullif(p_order->>'created_at', '')::timestamptz, v_order.created_at);
  v_receipt_number := nullif(trim(coalesce(p_order->>'receipt_number', '')), '');
  v_payment_method := coalesce(nullif(p_order->>'payment_method', '')::public.payment_method, v_order.payment_method);
  v_payment_status := coalesce(nullif(p_order->>'payment_status', '')::public.payment_status, v_order.payment_status);
  v_payment_ref := nullif(trim(coalesce(p_order->>'payment_reference', '')), '');

  -- Validate every line item and determine whether the edited sale affects live stock
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_product_id := nullif(v_item->>'product_id', '')::uuid;
    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    v_unit_price := coalesce((v_item->>'unit_price_kes')::numeric, 0);
    v_order_type := (v_item->>'order_type')::public.order_type;
    v_line_branch_id := coalesce(nullif(v_item->>'branch_id', '')::uuid, v_branch_id);

    if v_product_id is null or v_qty <= 0 or v_unit_price < 0 then
      raise exception 'Each sale line requires a product, positive quantity, and non-negative price.';
    end if;

    select id, is_active into v_product from public.products where id = v_product_id;
    if not found or (
      not v_product.is_active
      and not exists (select 1 from public.order_items where order_id = p_order_id and product_id = v_product_id)
    ) then
      raise exception 'A product in this sale is missing or inactive.';
    end if;

    select stock_cutoff_at into v_line_cutoff from public.branches where id = v_line_branch_id;
    if v_line_cutoff is null or v_new_created_at >= v_line_cutoff then
      v_new_affects_stock := true;
    end if;

    v_new_subtotal := v_new_subtotal + (v_qty * v_unit_price);
  end loop;

  -- Snapshot existing order items before replacing them (for cost preservation & net stock reconciliation)
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'branch_id', coalesce(oi.branch_id, v_order.branch_id),
        'product_id', oi.product_id,
        'order_type', oi.order_type::text,
        'incoming_brand', oi.incoming_brand,
        'quantity', oi.quantity,
        'unit_cost_kes', oi.unit_cost_kes,
        'category', p.category,
        'brand', p.brand,
        'size_kg', p.size_kg,
        'refill_price_kes', p.refill_price_kes,
        'branch_cutoff', b.stock_cutoff_at
      )
    ),
    '[]'::jsonb
  )
  into v_old_items_json
  from public.order_items oi
  left join public.products p on p.id = oi.product_id
  left join public.branches b on b.id = coalesce(oi.branch_id, v_order.branch_id)
  where oi.order_id = p_order_id;

  -- Reconcile linked M-Pesa Till payment if payment status/method/transaction changed
  select id, trans_id into v_prev_mpesa
  from public.mpesa_transactions
  where matched_order_id = p_order_id
  limit 1
  for update;

  if v_payment_status <> 'paid'::public.payment_status or v_payment_method <> 'mpesa'::public.payment_method then
    if v_prev_mpesa.id is not null then
      update public.mpesa_transactions
      set status = 'unmatched',
          matched_order_id = null,
          matched_at = null,
          matched_by = null
      where id = v_prev_mpesa.id;
    end if;
  elsif v_mpesa_tx_id is not null then
    if v_prev_mpesa.id is not null and v_mpesa_tx_id = v_prev_mpesa.id then
      if v_payment_ref is null then
        v_payment_ref := v_prev_mpesa.trans_id;
      end if;
    else
      if v_prev_mpesa.id is not null then
        update public.mpesa_transactions
        set status = 'unmatched',
            matched_order_id = null,
            matched_at = null,
            matched_by = null
        where id = v_prev_mpesa.id;
      end if;

      select * into v_mpesa_tx
      from public.mpesa_transactions
      where id = v_mpesa_tx_id
      for update;

      if not found then
        raise exception 'Selected M-Pesa transaction was not found.';
      end if;
      if v_mpesa_tx.status <> 'unmatched' then
        raise exception 'M-Pesa receipt % has already been claimed or ignored.', v_mpesa_tx.trans_id;
      end if;

      update public.mpesa_transactions
      set status = 'matched',
          matched_order_id = p_order_id,
          matched_at = now(),
          matched_by = auth.uid()
      where id = v_mpesa_tx_id;

      if v_payment_ref is null then
        v_payment_ref := v_mpesa_tx.trans_id;
      end if;
    end if;
  end if;

  -- Replace order_items, preserving historical unit_cost_kes for matching (product_id, order_type) lines
  delete from public.order_items where order_id = p_order_id;

  insert into public.order_items (
    order_id, branch_id, product_id, order_type,
    outgoing_brand, incoming_brand, cylinder_size_kg,
    quantity, unit_price_kes, unit_cost_kes, subtotal_kes
  )
  select
    p_order_id,
    coalesce(nullif(x->>'branch_id', '')::uuid, v_branch_id),
    (x->>'product_id')::uuid,
    (x->>'order_type')::public.order_type,
    coalesce(x->>'outgoing_brand', ''),
    nullif(trim(coalesce(x->>'incoming_brand', '')), ''),
    nullif(x->>'cylinder_size_kg', '')::numeric,
    (x->>'quantity')::integer,
    (x->>'unit_price_kes')::numeric,
    coalesce(
      (
        select (old_el->>'unit_cost_kes')::numeric
        from jsonb_array_elements(v_old_items_json) old_el
        where nullif(old_el->>'product_id', '')::uuid = (x->>'product_id')::uuid
          and (old_el->>'order_type') = (x->>'order_type')
          and nullif(old_el->>'unit_cost_kes', '') is not null
        limit 1
      ),
      case
        when p.category = 'cylinder' and (x->>'order_type') = 'refill' then pc.refill_cost_kes
        when p.category = 'cylinder' then coalesce(pc.complete_cost_kes, pc.refill_cost_kes)
        else coalesce(pc.unit_cost_kes, pc.complete_cost_kes, pc.refill_cost_kes)
      end
    ),
    (x->>'quantity')::integer * (x->>'unit_price_kes')::numeric
  from jsonb_array_elements(p_items) as x
  left join public.products p on p.id = (x->>'product_id')::uuid
  left join public.product_costs pc on pc.product_id = (x->>'product_id')::uuid;

  -- Compute and apply NET stock deltas (old reversal + new deduction)
  for v_delta in
    with old_lines as (
      select
        (el->>'branch_id')::uuid as branch_id,
        nullif(el->>'product_id', '')::uuid as product_id,
        (el->>'order_type') as order_type,
        nullif(el->>'incoming_brand', '') as incoming_brand,
        (el->>'quantity')::integer as quantity,
        el->>'category' as category,
        el->>'brand' as brand,
        nullif(el->>'size_kg', '')::numeric as size_kg,
        nullif(el->>'refill_price_kes', '')::numeric as refill_price_kes,
        nullif(el->>'branch_cutoff', '')::timestamptz as branch_cutoff
      from jsonb_array_elements(v_old_items_json) as el
      where coalesce(v_order.affects_stock, true)
        and nullif(el->>'product_id', '') is not null
        and (nullif(el->>'branch_cutoff', '') is null or v_order.created_at >= (el->>'branch_cutoff')::timestamptz)
    ),
    new_lines as (
      select
        coalesce(oi.branch_id, v_branch_id) as branch_id,
        oi.product_id,
        oi.order_type::text as order_type,
        oi.incoming_brand,
        oi.quantity,
        p.category,
        p.brand,
        p.size_kg,
        p.refill_price_kes
      from public.order_items oi
      join public.products p on p.id = oi.product_id
      join public.branches b on b.id = coalesce(oi.branch_id, v_branch_id)
      where oi.order_id = p_order_id
        and (b.stock_cutoff_at is null or v_new_created_at >= b.stock_cutoff_at)
    ),
    raw_deltas as (
      -- Reverse old full deductions
      select branch_id, product_id, quantity as full_delta, 0 as empty_delta
      from old_lines
      union all
      -- Reverse old empty additions
      select
        ol.branch_id,
        coalesce(
          (
            select rp.id
            from public.products rp
            where ol.incoming_brand is not null
              and ol.size_kg is not null
              and rp.category = ol.category
              and lower(rp.brand) = lower(ol.incoming_brand)
              and rp.size_kg = ol.size_kg
            limit 1
          ),
          ol.product_id
        ) as product_id,
        0 as full_delta,
        -ol.quantity as empty_delta
      from old_lines ol
      where ol.order_type = 'refill'
        and (
          ol.category = 'cylinder'
          or (ol.category = 'water' and coalesce(ol.refill_price_kes, 0) > 0 and lower(coalesce(ol.brand, '')) <> 'japeli')
        )
      union all
      -- Apply new full deductions
      select branch_id, product_id, -quantity as full_delta, 0 as empty_delta
      from new_lines
      union all
      -- Apply new empty additions
      select
        nl.branch_id,
        coalesce(
          (
            select rp.id
            from public.products rp
            where nl.incoming_brand is not null
              and nl.size_kg is not null
              and rp.category = nl.category
              and lower(rp.brand) = lower(nl.incoming_brand)
              and rp.size_kg = nl.size_kg
            limit 1
          ),
          nl.product_id
        ) as product_id,
        0 as full_delta,
        nl.quantity as empty_delta
      from new_lines nl
      where nl.order_type = 'refill'
        and (
          nl.category = 'cylinder'
          or (nl.category = 'water' and coalesce(nl.refill_price_kes, 0) > 0 and lower(coalesce(nl.brand, '')) <> 'japeli')
        )
    )
    select
      branch_id,
      product_id,
      sum(full_delta)::integer as full_delta,
      sum(empty_delta)::integer as empty_delta
    from raw_deltas
    group by branch_id, product_id
    having sum(full_delta) <> 0 or sum(empty_delta) <> 0
    order by branch_id, product_id
  loop
    if not v_has_stock_delta then
      v_has_stock_delta := true;
      perform set_config('app.stock_action', 'adjustment', true);
      perform set_config('app.stock_batch', p_order_id::text, true);
      perform set_config('app.stock_note', 'Edited sale ' || coalesce(v_receipt_number, v_order.order_number), true);
      perform set_config('app.stock_date', ((now() at time zone 'Africa/Nairobi')::date)::text, true);
    end if;

    select full_units, empty_units
    into v_inv
    from public.branch_inventory
    where branch_id = v_delta.branch_id and product_id = v_delta.product_id
    for update;

    if not found then
      if v_delta.full_delta < 0 then
        select name into v_product from public.products where id = v_delta.product_id;
        select name into v_branch_name from public.branches where id = v_delta.branch_id;
        raise exception 'Insufficient stock: % has 0 available at %, but % more requested.',
          coalesce(v_product.name, 'Product'), coalesce(v_branch_name, 'selected branch'), abs(v_delta.full_delta);
      end if;
      insert into public.branch_inventory(branch_id, product_id, full_units, empty_units, updated_at)
      values (v_delta.branch_id, v_delta.product_id, greatest(0, v_delta.full_delta), greatest(0, v_delta.empty_delta), now());
    else
      if v_inv.full_units + v_delta.full_delta < 0 then
        select name into v_product from public.products where id = v_delta.product_id;
        select name into v_branch_name from public.branches where id = v_delta.branch_id;
        raise exception 'Insufficient stock: % has % available at %, but % more requested.',
          coalesce(v_product.name, 'Product'), v_inv.full_units, coalesce(v_branch_name, 'selected branch'), abs(v_delta.full_delta);
      end if;
      update public.branch_inventory
      set full_units = full_units + v_delta.full_delta,
          empty_units = greatest(0, empty_units + v_delta.empty_delta),
          updated_at = now()
      where branch_id = v_delta.branch_id and product_id = v_delta.product_id;
    end if;
  end loop;

  v_new_delivery_status := case
    when v_is_walkin then 'delivered'::public.delivery_status
    when not v_order.is_pos_walkin and v_order.delivery_status in ('in_transit'::public.delivery_status, 'delivered'::public.delivery_status)
      then v_order.delivery_status
    when array_length(v_rider_ids, 1) > 0 then 'assigned'::public.delivery_status
    else 'pending'::public.delivery_status
  end;

  update public.orders
  set branch_id = v_branch_id,
      customer_id = v_customer_id,
      is_pos_walkin = v_is_walkin,
      rider_id = v_rider_ids[1],
      rider_ids = v_rider_ids,
      vehicle_plate = nullif(trim(coalesce(p_order->>'vehicle_plate', '')), ''),
      receipt_number = v_receipt_number,
      lpo_number = nullif(trim(coalesce(p_order->>'lpo_number', '')), ''),
      sale_comment = nullif(trim(coalesce(p_order->>'sale_comment', '')), ''),
      customer_name = coalesce(nullif(trim(coalesce(p_order->>'customer_name', '')), ''), v_order.customer_name),
      customer_phone = coalesce(nullif(trim(coalesce(p_order->>'customer_phone', '')), ''), v_order.customer_phone),
      delivery_estate = case when v_is_walkin then null else nullif(trim(coalesce(p_order->>'delivery_estate', '')), '') end,
      delivery_address = case when v_is_walkin then null else nullif(trim(coalesce(p_order->>'delivery_address', '')), '') end,
      delivery_status = v_new_delivery_status,
      payment_method = v_payment_method,
      payment_status = v_payment_status,
      payment_reference = v_payment_ref,
      subtotal_kes = v_new_subtotal,
      delivery_fee_kes = v_delivery_fee,
      total_kes = v_new_subtotal + v_delivery_fee,
      affects_stock = v_new_affects_stock,
      assigned_at = case
        when not v_is_walkin and array_length(v_rider_ids, 1) > 0 then coalesce(v_order.assigned_at, now())
        else null
      end,
      delivered_at = case
        when v_is_walkin then v_new_created_at
        when v_new_delivery_status = 'delivered'::public.delivery_status then coalesce(v_order.delivered_at, v_new_created_at)
        else null
      end,
      created_at = v_new_created_at,
      updated_at = now()
  where id = p_order_id;

  return p_order_id;
end;
$$;

revoke all on function public.update_pos_order(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.update_pos_order(uuid, jsonb, jsonb) to authenticated;

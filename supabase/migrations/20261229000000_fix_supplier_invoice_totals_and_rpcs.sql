-- Fix silent KES 0 supplier invoice totals caused by missing UPDATE RLS policy on
-- append-only supplier_invoices, and replace FOR UPDATE row locks on append-only
-- supplier_invoices / supplier_payments with transaction-scoped advisory locks so
-- SECURITY INVOKER RPCs work without granting UPDATE permissions.

-- 1. Backfill existing supplier invoice totals from their recorded line items.
with item_totals as (
  select
    invoice_id,
    coalesce(round(sum(line_total_kes), 2), 0)::numeric(14,2) as calc_subtotal
  from public.supplier_invoice_items
  group by invoice_id
)
update public.supplier_invoices i
set
  subtotal_kes = it.calc_subtotal,
  total_kes = it.calc_subtotal + coalesce(i.tax_kes, 0)
from item_totals it
where i.id = it.invoice_id
  and (
    i.subtotal_kes is distinct from it.calc_subtotal
    or i.total_kes is distinct from (it.calc_subtotal + coalesce(i.tax_kes, 0))
  );

-- 2. Replace post_supplier_invoice: pre-validate & compute subtotal/total before INSERT
--    so no UPDATE on public.supplier_invoices is ever required.
create or replace function public.post_supplier_invoice(p_invoice jsonb, p_items jsonb)
returns uuid language plpgsql security invoker set search_path = public, auth
as $$
declare
  v_id uuid := gen_random_uuid();
  v_supplier_id uuid := (p_invoice->>'supplier_id')::uuid;
  v_branch_id uuid := (p_invoice->>'branch_id')::uuid;
  v_invoice_number text := trim(coalesce(p_invoice->>'invoice_number',''));
  v_invoice_date date := coalesce((p_invoice->>'invoice_date')::date, current_date);
  v_due_date date := nullif(p_invoice->>'due_date','')::date;
  v_tax numeric(14,2) := greatest(coalesce((p_invoice->>'tax_kes')::numeric,0),0);
  v_subtotal numeric(14,2) := 0;
  v_branch record;
  v_cutoff_date date;
  v_is_pre_cutoff boolean := false;
  v_item jsonb;
  v_product_id uuid;
  v_product record;
  v_qty numeric(14,3);
  v_unit_cost numeric(14,2);
  v_requested_track boolean;
  v_requested_mode text;
  v_track boolean;
  v_stock_mode text;
  v_description text;
  v_inv record;
begin
  if public.current_user_role() not in ('admin','director','operator') then
    raise exception 'You are not authorised to post supplier invoices.';
  end if;
  if v_supplier_id is null or v_branch_id is null or v_invoice_number = '' then
    raise exception 'Supplier, branch and supplier invoice number are required.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one invoice line.';
  end if;
  if not exists(select 1 from public.suppliers where id=v_supplier_id and is_active) then
    raise exception 'Select an active supplier.';
  end if;

  select id, is_active, stock_cutoff_at
  into v_branch
  from public.branches
  where id = v_branch_id;

  if not found or not v_branch.is_active then
    raise exception 'Select an active branch.';
  end if;

  v_cutoff_date := case
    when v_branch.stock_cutoff_at is not null
      then (v_branch.stock_cutoff_at at time zone 'Africa/Nairobi')::date
    else null
  end;
  v_is_pre_cutoff := (v_cutoff_date is not null and v_invoice_date < v_cutoff_date);

  -- Pass 1: validate all lines and compute subtotal before inserting the invoice header.
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_product_id := nullif(v_item->>'product_id','')::uuid;
    v_qty := (v_item->>'quantity')::numeric;
    v_unit_cost := (v_item->>'unit_cost_kes')::numeric;
    v_requested_track := coalesce((v_item->>'track_stock')::boolean, false);
    v_description := trim(coalesce(v_item->>'description',''));
    v_requested_mode := coalesce(nullif(v_item->>'stock_mode', ''), case when v_requested_track then 'complete' else 'none' end);

    if v_qty is null or v_qty <= 0 or v_unit_cost is null or v_unit_cost < 0 or v_description = '' then
      raise exception 'Each invoice line needs a description, positive quantity and non-negative unit cost.';
    end if;
    if v_requested_mode not in ('refill', 'complete', 'none') then
      raise exception 'Invalid stock mode on invoice line.';
    end if;

    if v_is_pre_cutoff then
      v_track := false;
    else
      v_track := v_requested_track;
    end if;

    if v_track and (v_product_id is null or v_qty <> trunc(v_qty)) then
      raise exception 'Stock-tracked lines require a product and whole-number quantity.';
    end if;

    if v_product_id is not null then
      if not exists(select 1 from public.products where id = v_product_id and is_active) then
        raise exception 'An invoice line references an inactive or missing product.';
      end if;
    end if;

    v_subtotal := v_subtotal + round(v_qty * v_unit_cost, 2);
  end loop;

  insert into public.supplier_invoices(
    id, supplier_id, branch_id, invoice_number, invoice_date, due_date,
    subtotal_kes, tax_kes, total_kes, notes, affects_stock, created_by, posted_by
  )
  values(
    v_id, v_supplier_id, v_branch_id, v_invoice_number, v_invoice_date, v_due_date,
    v_subtotal, v_tax, v_subtotal + v_tax, nullif(p_invoice->>'notes',''), not v_is_pre_cutoff, auth.uid(), auth.uid()
  );

  perform set_config('app.stock_action', 'purchase', true);
  perform set_config('app.stock_batch', v_id::text, true);
  perform set_config('app.stock_note', 'Invoice ' || v_invoice_number, true);
  perform set_config('app.stock_date', v_invoice_date::text, true);

  -- Pass 2: insert line items, sync product costs, and apply live stock mutations.
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_product_id := nullif(v_item->>'product_id','')::uuid;
    v_qty := (v_item->>'quantity')::numeric;
    v_unit_cost := (v_item->>'unit_cost_kes')::numeric;
    v_requested_track := coalesce((v_item->>'track_stock')::boolean, false);
    v_description := trim(coalesce(v_item->>'description',''));
    v_requested_mode := coalesce(nullif(v_item->>'stock_mode', ''), case when v_requested_track then 'complete' else 'none' end);

    if v_is_pre_cutoff then
      v_track := false;
      v_stock_mode := 'none';
    else
      v_track := v_requested_track;
      v_stock_mode := case when v_track then v_requested_mode else 'none' end;
    end if;

    v_product := null;
    if v_product_id is not null then
      select id, name, category, brand, refill_price_kes, is_active
      into v_product
      from public.products
      where id = v_product_id;
    end if;

    insert into public.supplier_invoice_items(invoice_id,product_id,description,quantity,unit_cost_kes,line_total_kes,track_stock,stock_mode)
    values(v_id,v_product_id,v_description,v_qty,v_unit_cost,round(v_qty*v_unit_cost,2),v_track,v_stock_mode);

    if v_product_id is not null and v_unit_cost > 0 then
      -- Pre-cutoff historical invoices only fill missing product_costs and never overwrite newer costs
      perform public.sync_product_cost_from_invoice(
        v_product_id,
        v_product.category::text,
        case when v_requested_mode = 'none' then 'complete' else v_requested_mode end,
        v_unit_cost,
        v_is_pre_cutoff
      );
    end if;

    if v_track then
      if v_stock_mode = 'refill' then
        select full_units, empty_units
        into v_inv
        from public.branch_inventory
        where branch_id = v_branch_id and product_id = v_product_id
        for update;

        if not found or coalesce(v_inv.empty_units, 0) < v_qty::integer then
          raise exception 'Cannot refill % x %: branch only has % empty containers available.',
            v_qty::integer, coalesce(v_product.name, v_description), coalesce(v_inv.empty_units, 0);
        end if;

        update public.branch_inventory
        set full_units = full_units + v_qty::integer,
            empty_units = empty_units - v_qty::integer,
            updated_at = now()
        where branch_id = v_branch_id and product_id = v_product_id;
      else
        insert into public.branch_inventory(branch_id,product_id,full_units,empty_units,updated_at)
        values(v_branch_id,v_product_id,v_qty::integer,0,now())
        on conflict(branch_id,product_id) do update
        set full_units = public.branch_inventory.full_units + excluded.full_units,
            updated_at = now();
      end if;
    end if;
  end loop;

  return v_id;
end;
$$;

-- 3. Replace post_supplier_credit_note: use pg_advisory_xact_lock instead of FOR UPDATE
--    on append-only supplier_invoices.
create or replace function public.post_supplier_credit_note(p_credit jsonb)
returns uuid language plpgsql security invoker set search_path = public, auth
as $$
declare
  v_id uuid := gen_random_uuid();
  v_invoice_id uuid := nullif(p_credit->>'invoice_id','')::uuid;
  v_number text := trim(coalesce(p_credit->>'credit_note_number',''));
  v_date date := coalesce(nullif(p_credit->>'credit_note_date','')::date,current_date);
  v_amount numeric(14,2) := (p_credit->>'amount_kes')::numeric;
  v_reason text := trim(coalesce(p_credit->>'reason',''));
  v_supplier_id uuid;
  v_total numeric(14,2);
  v_paid numeric(14,2);
  v_credited numeric(14,2);
begin
  if public.current_user_role() not in ('admin','director') then raise exception 'Only administrators and directors can post supplier credit notes.'; end if;
  if v_invoice_id is null or v_number = '' or v_amount is null or v_amount <= 0 or length(v_reason) < 5 then raise exception 'Invoice, credit note number, positive amount and a clear reason are required.'; end if;
  perform pg_advisory_xact_lock(hashtext('supplier_invoice:' || v_invoice_id::text));
  select supplier_id, total_kes into v_supplier_id, v_total from public.supplier_invoices where id = v_invoice_id and status = 'posted';
  if not found then raise exception 'Select a valid posted supplier invoice.'; end if;
  select coalesce(sum(a.amount_kes),0) into v_paid
  from public.supplier_payment_allocations a join public.supplier_payments p on p.id=a.payment_id
  left join public.supplier_payment_reversals r on r.payment_id=p.id
  where a.invoice_id=v_invoice_id and r.id is null;
  select coalesce(sum(amount_kes),0) into v_credited from public.supplier_credit_notes where invoice_id=v_invoice_id;
  if v_amount > greatest(v_total-v_paid-v_credited,0) then raise exception 'Credit note exceeds the unpaid invoice balance. This workflow does not create supplier credit on already-paid amounts.'; end if;
  insert into public.supplier_credit_notes(id,supplier_id,invoice_id,credit_note_number,credit_note_date,amount_kes,reason,created_by)
  values(v_id,v_supplier_id,v_invoice_id,v_number,v_date,v_amount,v_reason,auth.uid());
  return v_id;
end;
$$;

-- 4. Replace reverse_supplier_payment: use pg_advisory_xact_lock instead of FOR UPDATE
--    on append-only supplier_payments.
create or replace function public.reverse_supplier_payment(p_payment_id uuid,p_reversal_date date,p_reason text)
returns uuid language plpgsql security invoker set search_path = public, auth
as $$
declare v_id uuid := gen_random_uuid(); v_supplier_id uuid;
begin
  if public.current_user_role() not in ('admin','director') then raise exception 'Only administrators and directors can reverse supplier payments.'; end if;
  if p_payment_id is null or length(trim(coalesce(p_reason,''))) < 5 then raise exception 'Select a payment and provide a clear reversal reason.'; end if;
  perform pg_advisory_xact_lock(hashtext('supplier_payment:' || p_payment_id::text));
  select supplier_id into v_supplier_id from public.supplier_payments where id = p_payment_id;
  if not found then raise exception 'Supplier payment not found.'; end if;
  if exists(select 1 from public.supplier_payment_reversals where payment_id=p_payment_id) then raise exception 'This supplier payment has already been reversed.'; end if;
  insert into public.supplier_payment_reversals(id,supplier_id,payment_id,reversal_date,reason,created_by)
  values(v_id,v_supplier_id,p_payment_id,coalesce(p_reversal_date,current_date),trim(p_reason),auth.uid());
  return v_id;
end;
$$;

-- 5. Replace record_supplier_payment: use pg_advisory_xact_lock instead of FOR UPDATE
--    on append-only supplier_invoices while keeping FOR UPDATE on suppliers.
create or replace function public.record_supplier_payment(p_payment jsonb, p_allocations jsonb)
returns uuid language plpgsql security invoker set search_path = public, auth
as $$
declare
  v_id uuid := gen_random_uuid(); v_supplier_id uuid := (p_payment->>'supplier_id')::uuid;
  v_amount numeric(14,2) := (p_payment->>'amount_kes')::numeric;
  v_date date := coalesce((p_payment->>'payment_date')::date,current_date);
  v_method text := coalesce(p_payment->>'payment_method',''); v_alloc jsonb;
  v_invoice_id uuid; v_alloc_amount numeric(14,2); v_sum numeric(14,2) := 0;
  v_outstanding numeric(14,2); v_opening_paid numeric(14,2); v_opening numeric(14,2); v_credited numeric(14,2);
begin
  if public.current_user_role() not in ('admin','director','operator') then raise exception 'You are not authorised to record supplier payments.'; end if;
  if v_supplier_id is null or v_amount is null or v_amount <= 0 then raise exception 'Select a supplier and enter a valid payment amount.'; end if;
  if v_method not in ('cash','mpesa','bank_transfer','cheque','pdq') then raise exception 'Select a valid payment method.'; end if;
  if jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations)=0 then raise exception 'Allocate the payment to one or more outstanding balances.'; end if;
  perform 1 from public.suppliers where id=v_supplier_id for update;
  if not found then raise exception 'Supplier not found.'; end if;
  insert into public.supplier_payments(id,supplier_id,payment_date,amount_kes,payment_method,reference,notes,created_by)
  values(v_id,v_supplier_id,v_date,v_amount,v_method,nullif(p_payment->>'reference',''),nullif(p_payment->>'notes',''),auth.uid());
  for v_alloc in select value from jsonb_array_elements(p_allocations) loop
    v_invoice_id := nullif(v_alloc->>'invoice_id','')::uuid; v_alloc_amount := (v_alloc->>'amount_kes')::numeric;
    if v_alloc_amount is null or v_alloc_amount <= 0 then raise exception 'Payment allocations must be positive.'; end if;
    if v_invoice_id is null then
      select opening_balance_kes into v_opening from public.suppliers where id=v_supplier_id;
      select coalesce(sum(a.amount_kes),0) into v_opening_paid from public.supplier_payment_allocations a
      join public.supplier_payments p on p.id=a.payment_id left join public.supplier_payment_reversals r on r.payment_id=p.id
      where p.supplier_id=v_supplier_id and a.invoice_id is null and r.id is null;
      if v_alloc_amount > greatest(v_opening-v_opening_paid,0) then raise exception 'Payment exceeds the supplier opening balance remaining.'; end if;
    else
      perform pg_advisory_xact_lock(hashtext('supplier_invoice:' || v_invoice_id::text));
      perform 1 from public.supplier_invoices where id = v_invoice_id and supplier_id = v_supplier_id and status = 'posted';
      if not found then raise exception 'Invoice does not belong to this supplier.'; end if;
      select i.total_kes-coalesce(sum(a.amount_kes) filter (where r.id is null),0) into v_outstanding
      from public.supplier_invoices i left join public.supplier_payment_allocations a on a.invoice_id=i.id
      left join public.supplier_payments p on p.id=a.payment_id left join public.supplier_payment_reversals r on r.payment_id=p.id
      where i.id=v_invoice_id group by i.id;
      select coalesce(sum(amount_kes),0) into v_credited from public.supplier_credit_notes where invoice_id=v_invoice_id;
      v_outstanding := v_outstanding-v_credited;
      if v_alloc_amount > greatest(v_outstanding,0) then raise exception 'Payment exceeds the invoice balance remaining.'; end if;
    end if;
    insert into public.supplier_payment_allocations(payment_id,invoice_id,amount_kes) values(v_id,v_invoice_id,v_alloc_amount);
    v_sum := v_sum+v_alloc_amount;
  end loop;
  if round(v_sum,2) <> round(v_amount,2) then raise exception 'The allocated amount must equal the payment amount.'; end if;
  return v_id;
end;
$$;

-- 6. Tighten append-only table grants and re-apply function execute permissions.
revoke update, delete, truncate on public.supplier_invoices, public.supplier_invoice_items, public.supplier_payments, public.supplier_payment_allocations from authenticated;

revoke all on function public.post_supplier_invoice(jsonb,jsonb) from public, anon;
revoke all on function public.post_supplier_credit_note(jsonb) from public, anon;
revoke all on function public.reverse_supplier_payment(uuid,date,text) from public, anon;
revoke all on function public.record_supplier_payment(jsonb,jsonb) from public, anon;
grant execute on function public.post_supplier_invoice(jsonb,jsonb) to authenticated;
grant execute on function public.post_supplier_credit_note(jsonb) to authenticated;
grant execute on function public.reverse_supplier_payment(uuid,date,text) to authenticated;
grant execute on function public.record_supplier_payment(jsonb,jsonb) to authenticated;

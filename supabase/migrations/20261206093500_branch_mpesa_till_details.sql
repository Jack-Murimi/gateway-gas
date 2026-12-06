-- Store M-Pesa Buy Goods Till name alongside mpesa_shortcode on branches
-- and configure Lavington, Jamhuri, and Kileleshwa tills.

alter table public.branches
  add column if not exists mpesa_till_name text;

update public.branches
set
  mpesa_shortcode = '3013327',
  mpesa_till_name = 'Gateway Gas Enterprises'
where code = 'LVN-02';

update public.branches
set
  mpesa_shortcode = '878676',
  mpesa_till_name = 'Gateway Gas Enterprises'
where code in ('JMH-03', 'KLH-04');

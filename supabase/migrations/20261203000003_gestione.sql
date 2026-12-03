-- =====================================================================
-- Clessi · funzioni per l'area farmacia e il pannello Clessi (web)
-- =====================================================================

-- Il gruppo di lavoro del negozio, con le email (le vede solo chi ne fa parte)
create or replace function public.business_team(p_business uuid)
returns table (user_id uuid, email text, full_name text, role public.member_role, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, p.full_name, m.role, m.created_at
    from public.business_members m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
   where m.business_id = p_business and (public.is_member(p_business) or public.is_admin())
   order by m.role, m.created_at
$$;

-- Pannello Clessi: un errore Stripe sistemato a mano dalla dashboard Stripe
create or replace function public.admin_clear_stripe_error(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Solo Clessi' using errcode = '42501'; end if;
  update public.orders set stripe_sync_error = null where id = p_order;
  insert into public.order_events (order_id, status, actor, note)
  select id, status, auth.uid(), 'Errore Stripe sistemato a mano' from public.orders where id = p_order;
end $$;

revoke all on function public.business_team(uuid), public.admin_clear_stripe_error(uuid) from public, anon;
grant execute on function public.business_team(uuid), public.admin_clear_stripe_error(uuid) to authenticated;

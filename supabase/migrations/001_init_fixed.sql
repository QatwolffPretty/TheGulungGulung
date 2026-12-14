begin;
create schema if not exists private;
revoke all on schema private from public;
create table private.admins (user_id uuid primary key references auth.users(id) on delete cascade);
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.admins where user_id=auth.uid())$$;
revoke all on function public.is_admin() from public; grant execute on function public.is_admin() to anon,authenticated;
create table public.settings (id int primary key check(id=1), headline text not null, description text not null, announcement text not null, whatsapp text not null default '', qr_url text not null default '', location text not null, terms text not null, shop_open boolean not null default false);
insert into public.settings values (1,'Good things roll.','Fresh rolls, your favourite fillings, and two signature sauces.','Daily pre-orders · Muslim made','','','Ampang, KL','Pre-order minimum 2 days; 20 rolls or more: 4 days. Full payment after seller confirmation. No COD. Please contact us regarding allergies. Delivery by customer-arranged rider or self pickup.',false);
create table public.products (id int generated always as identity primary key, name text not null, category text not null, rolls int not null check(rolls between 0 and 100), price numeric(12,2) not null check(price>=0), image text not null default '', available boolean not null default true);
insert into public.products(name,category,rolls,price,image) values
('Ayam','Basic',1,3.5,'assets/ayam.webp'),('Daging','Basic',1,4,'assets/daging.webp'),('Udang','Basic',1,4.5,'assets/udang.webp'),('Tofu','Basic',1,3,'assets/tofu.webp'),('Ramen','Basic',1,4,''),
('Ayam','Set of 3',3,10.5,'assets/ayam.webp'),('Daging','Set of 3',3,12,'assets/daging.webp'),('Udang','Set of 3',3,13.5,'assets/udang.webp'),('Tofu','Set of 3',3,9,'assets/tofu.webp'),('Ramen','Set of 3',3,12,''),
('Ayam','Premium',5,17.5,'assets/ayam.webp'),('Daging','Premium',5,20,'assets/daging.webp'),('Udang','Premium',5,22.5,'assets/udang.webp'),('Tofu','Premium',5,15,'assets/tofu.webp'),('Ramen','Premium',5,15,''),('Mix all flavour','Premium',5,20,''),('Sos Merah','Add-on',0,3,''),('Sos Hijau','Add-on',0,3,'');
create table public.ingredients (id bigint generated always as identity primary key, name text not null, pack_cost numeric(12,2) not null check(pack_cost>=0), usable_qty numeric(12,3) not null check(usable_qty>0), unit text not null);
create table public.recipes (product_id int references public.products(id) on delete cascade, ingredient_id bigint references public.ingredients(id) on delete restrict, qty numeric(12,3) not null check(qty>0), primary key(product_id,ingredient_id));
create table public.product_costs (product_id int primary key references public.products(id) on delete cascade, extra_cost numeric(12,2) not null default 0 check(extra_cost>=0), target_margin numeric(5,2) not null default 40 check(target_margin>=0 and target_margin<100), overhead numeric(12,2) not null default 0 check(overhead>=0));
create table public.orders (id uuid primary key default gen_random_uuid(), tracking_token uuid not null default gen_random_uuid(), created_at timestamptz not null default now(), request_id uuid not null unique, customer text not null, phone text not null, fulfilment text not null check(fulfilment in ('Pickup','Grab / Lalamove')), requested_date date not null, notes text not null default '', channel text not null check(channel in ('Website','WhatsApp')), items jsonb not null, total numeric(12,2) not null check(total>=0), cogs numeric(12,2), status text not null default 'Pending payment' check(status in ('Pending payment','Payment review','Ongoing','OTW','Delivered','Cancelled')), payment_ref text not null default '', paid_at timestamptz, delivered_at timestamptz, notified_at timestamptz, notification_attempt_at timestamptz);
create table public.expenses (id bigint generated always as identity primary key, spent_on date not null, description text not null, amount numeric(12,2) not null check(amount>=0));
-- Public catalog only; costs, orders, expenses and settings writes restricted.
do $$declare t text; begin foreach t in array array['settings','products','ingredients','recipes','product_costs','orders','expenses'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 execute format('create policy admin_access on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',t);
 end loop; end$$;
-- Orders are writable only through controlled RPC, even by admin.
revoke insert,update,delete on public.orders from authenticated;
grant select,update on public.orders to service_role;
grant select on public.settings,public.products to anon;
create policy public_settings on public.settings for select to anon,authenticated using(true);
create policy public_products on public.products for select to anon,authenticated using(available);
grant usage,select on all sequences in schema public to authenticated;
create function private.product_cost(pid int) returns numeric language sql stable set search_path='' as $$
 select case when not exists(select 1 from public.recipes where product_id=pid) then null else round((select sum(r.qty*i.pack_cost/i.usable_qty) from public.recipes r join public.ingredients i on i.id=r.ingredient_id where r.product_id=pid)+coalesce((select extra_cost from public.product_costs where product_id=pid),0),2) end
$$;
create function public.place_order(p_request uuid,p_customer text,p_phone text,p_date date,p_method text,p_notes text,p_items jsonb,p_channel text default 'Website') returns jsonb language plpgsql security definer set search_path='' as $$
declare x record; pr public.products%rowtype; result public.orders%rowtype; lines jsonb:='[]'; subtotal numeric:=0; totalcost numeric:=0; c numeric; n int:=0; countqty int:=0; begin
 if p_request is null or p_channel is null or p_channel not in ('Website','WhatsApp') or (p_channel='WhatsApp' and not public.is_admin()) then raise exception 'Invalid request'; end if;
 if not coalesce((select shop_open from public.settings where id=1),false) and not public.is_admin() then raise exception 'Shop is closed'; end if;
 if p_customer is null or length(trim(p_customer)) not between 2 and 100 or p_phone is null or p_phone !~ '^[+0-9 ()-]{7,25}$' or p_notes is null or length(p_notes)>1000 or p_method is null or p_method not in ('Pickup','Grab / Lalamove') or p_date is null then raise exception 'Invalid customer details'; end if;
 -- Request UUID is an unguessable retry credential. No customer PII returned.
 select * into result from public.orders where request_id=p_request and customer=trim(p_customer) and phone=trim(p_phone) and channel=p_channel;
 if found then return jsonb_build_object('id',result.id,'token',result.tracking_token,'total',result.total,'status',result.status); end if;
 if p_channel='Website' then
  perform pg_advisory_xact_lock(hashtextextended(regexp_replace(p_phone,'[^0-9]','','g'),0));
  if (select count(*) from public.orders where regexp_replace(phone,'[^0-9]','','g')=regexp_replace(p_phone,'[^0-9]','','g') and created_at>now()-interval '15 minutes')>=5 then raise exception 'Too many recent requests; contact the seller'; end if;
 end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Invalid cart'; end if;
 for x in select * from jsonb_to_recordset(p_items) as a(id int,qty int) loop
  if x.id is null or x.qty is null or x.qty not between 1 and 100 or exists(select 1 from jsonb_array_elements(lines) l where (l->>'id')::int=x.id) then raise exception 'Invalid quantity or duplicate item'; end if;
  select * into pr from public.products where id=x.id and available for share; if not found then raise exception 'Product unavailable'; end if;
  c:=private.product_cost(pr.id); subtotal:=subtotal+pr.price*x.qty; totalcost:=totalcost+c*x.qty; n:=n+pr.rolls*x.qty; countqty:=countqty+x.qty;
  lines:=lines||jsonb_build_array(jsonb_build_object('id',pr.id,'name',pr.name,'category',pr.category,'qty',x.qty,'price',pr.price,'cost',c));
 end loop;
 if countqty>200 or n>500 then raise exception 'Contact us for large orders'; end if;
 if p_date < (now() at time zone 'Asia/Kuala_Lumpur')::date + (case when n>=20 then 4 else 2 end) then raise exception 'Pre-order date too early'; end if;
 insert into public.orders(request_id,customer,phone,requested_date,fulfilment,notes,channel,items,total,cogs) values(p_request,trim(p_customer),trim(p_phone),p_date,p_method,p_notes,p_channel,lines,subtotal,totalcost) on conflict(request_id) do nothing returning * into result;
 if result.id is null then select * into result from public.orders where request_id=p_request and customer=trim(p_customer) and phone=trim(p_phone) and channel=p_channel; if not found then raise exception 'Duplicate submission'; end if; end if;
 return jsonb_build_object('id',result.id,'token',result.tracking_token,'total',result.total,'status',result.status);
end$$;
create function public.track_order(p_id uuid,p_token uuid) returns jsonb language sql stable security definer set search_path='' as $$select jsonb_build_object('id',id,'status',status,'total',total,'requested_date',requested_date,'fulfilment',fulfilment,'created_at',created_at) from public.orders where id=p_id and tracking_token=p_token$$;
create function public.submit_payment(p_id uuid,p_token uuid,p_ref text) returns void language plpgsql security definer set search_path='' as $$begin
 if p_ref is null or length(trim(p_ref)) not between 3 and 150 then raise exception 'Enter payment reference'; end if;
 update public.orders set payment_ref=trim(p_ref),status='Payment review' where id=p_id and tracking_token=p_token and status='Pending payment'; if not found then raise exception 'Order not found or payment already submitted'; end if;
end$$;
create function public.update_order(p_id uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$declare o public.orders%rowtype; begin
 if not public.is_admin() then raise exception 'Forbidden'; end if;
 select * into o from public.orders where id=p_id for update; if not found then raise exception 'Order not found'; end if;
 if not ((o.status in ('Pending payment','Payment review') and p_status in ('Ongoing','Cancelled')) or (o.status='Payment review' and p_status='Pending payment') or (o.status='Ongoing' and ((o.fulfilment='Pickup' and p_status='Delivered') or (o.fulfilment<>'Pickup' and p_status='OTW'))) or (o.status='OTW' and p_status='Delivered')) then raise exception 'Invalid status transition'; end if;
 update public.orders set status=p_status,paid_at=case when p_status='Ongoing' then now() else paid_at end,delivered_at=case when p_status='Delivered' then now() else delivered_at end where id=p_id;
end$$;
-- Claim notification atomically, with 2-minute retry lease. Telegram delivery is at-least-once.
create function public.claim_notifications() returns table(id uuid,total numeric,channel text,requested_date date) language sql security definer set search_path='' as $$
 with picked as (select o.id from public.orders o where o.notified_at is null and (o.notification_attempt_at is null or o.notification_attempt_at<now()-interval '2 minutes') order by o.created_at limit 20 for update skip locked), updated as (update public.orders o set notification_attempt_at=now() from picked where o.id=picked.id returning o.id,o.total,o.channel,o.requested_date) select * from updated
$$;
revoke all on function public.place_order(uuid,text,text,date,text,text,jsonb,text),public.track_order(uuid,uuid),public.submit_payment(uuid,uuid,text),public.update_order(uuid,text),public.claim_notifications() from public,anon,authenticated;
grant execute on function public.place_order(uuid,text,text,date,text,text,jsonb,text),public.track_order(uuid,uuid),public.submit_payment(uuid,uuid,text) to anon,authenticated;
grant execute on function public.update_order(uuid,text) to authenticated;
grant execute on function public.claim_notifications() to service_role;
create function public.save_recipe(p_product int,p_extra numeric,p_overhead numeric,p_margin numeric,p_rows jsonb) returns void language plpgsql security definer set search_path='' as $$begin
 if not public.is_admin() then raise exception 'Forbidden'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>200 then raise exception 'Invalid recipe'; end if;
 insert into public.product_costs(product_id,extra_cost,overhead,target_margin) values(p_product,p_extra,p_overhead,p_margin) on conflict(product_id) do update set extra_cost=excluded.extra_cost,overhead=excluded.overhead,target_margin=excluded.target_margin;
 delete from public.recipes where product_id=p_product;
 insert into public.recipes(product_id,ingredient_id,qty) select p_product,x.ingredient_id,x.qty from jsonb_to_recordset(p_rows) as x(ingredient_id bigint,qty numeric);
end$$;
revoke all on function public.save_recipe(int,numeric,numeric,numeric,jsonb) from public,anon,authenticated;
grant execute on function public.save_recipe(int,numeric,numeric,numeric,jsonb) to authenticated;
commit;

insert into stores(id,name,slug,pos_system,contact_email,legal_name,org_nr,legal_address,settlement_prefix) values
('627a00e2-b62b-4947-8f5c-42dc695983e6','Strikkefryd','strikkefryd','manual','a@example.com','Strikkefryd AS','917 415 137','Stasjonsgata 3, 3050 Mjøndalen','SF'),
('5c673bd5-f966-47ce-8694-99c497379779','Garnkilden','garnkilden','manual','b@example.com','Garnkilden AS','815 198 182','Torgveien 15A, 4016 Stavanger','GK');
create or replace function pg_temp.o(nm text, st uuid, f timestamptz, gr numeric, pf numeric) returns void language plpgsql as $$
declare r uuid; begin
 insert into routing_orders(shopify_order_id,shopify_order_name,shipping_inc_vat,payment_fee) values('gid://'||nm,nm,79,pf) returning id into r;
 insert into routing_groups(routing_order_id,group_no,status,assigned_store_id,assigned_at,fulfilled_at,gross_inc_vat,line_items) values(r,1,'fulfilled',st,f,f,gr,'[]');
end $$;
select pg_temp.o(n,'627a00e2-b62b-4947-8f5c-42dc695983e6',f::timestamptz,g,p) from (values
('#1019','2026-10-29T09:45:16Z',973,21.99),('#1020','2026-10-29T09:45:22Z',1312,28.43),('#1021','2026-10-29T09:45:07Z',783,27.00),('#1023','2026-10-28T18:20:12Z',525,13.48),('#1024','2026-10-28T18:19:51Z',525,22.06),('#1025','2026-10-30T13:01:47Z',973,21.99)) v(n,f,g,p);
select pg_temp.o('#2'||i,'627a00e2-b62b-4947-8f5c-42dc695983e6','2026-11-01T12:00Z'::timestamptz+(i-1)*interval '23 hours',525,13.48) from generate_series(1,30) i;

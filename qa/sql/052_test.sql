-- Prøver 052 mot en lokal Postgres 16: stub.sql (det Supabase har fra før), migrasjonene i rekkefølge (uten pg_cron og
-- pg_net; 034 stopper lokalt på et view som er fjernet), 052_data.sql, og så denne. Oktober hos Strikkefryd er de ekte
-- ordrene, så SF-2026-01 skal gi 4 384,19 kr. Feilene mot slutten er meningen.
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false), set_config('request.headers','{"x-garnly-actor":"test"}',false) \g /dev/null
insert into freight_invoices(supplier,invoice_no,invoice_date,recipient,store_id,kind,freight_ex_vat,fees_ex_vat,sum_ex_vat,vat,total,parcels)
values('Proteria','248843','2026-10-31','Strikkefryd AS','627a00e2-b62b-4947-8f5c-42dc695983e6','frakt',421,495,916,229,1145,5),
('Proteria','254078','2026-11-30','Strikkefryd AS','627a00e2-b62b-4947-8f5c-42dc695983e6','frakt',1980,0,1980,495,2475,29),
('Logistra','45165','2026-10-01',null,null,'annet',0,0,12924,3231,16155,null);
select invoice_no,ordrer,satser,forskjell,justering,kan_tas_med from freight_invoice_overview();
select periode,ordrer,til_utbetaling,returer,status from settlement_periods('627a00e2-b62b-4947-8f5c-42dc695983e6',12);
select number, til_utbetaling from issue_settlement_statement('627a00e2-b62b-4947-8f5c-42dc695983e6','2026-10-16');
select number from issue_settlement_statement('627a00e2-b62b-4947-8f5c-42dc695983e6','2026-11-01');
select apply_freight_invoice(id) from freight_invoices where kind='frakt' order by invoice_no;
select invoice_no,justering,kan_tas_med,periode,avregning_nr from freight_invoice_overview();
select periode,ordrer,til_utbetaling,returer,avvik from settlement_periods('627a00e2-b62b-4947-8f5c-42dc695983e6',12);
\set ON_ERROR_STOP 0
select apply_freight_invoice(id) from freight_invoices where invoice_no='254078';
select apply_freight_invoice(id) from freight_invoices where invoice_no='45165';
select undo_freight_invoice(id) from freight_invoices where invoice_no='248843';
select apply_freight_invoice(id) from freight_invoices where invoice_no='248843';
select number, til_utbetaling, returns from issue_settlement_statement('627a00e2-b62b-4947-8f5c-42dc695983e6','2026-11-16');
select undo_freight_invoice(id) from freight_invoices where invoice_no='254078';
select invoice_no,avregning_nr,justering from freight_invoice_overview();
reset role; set role authenticated; select * from freight_invoice_overview(); select * from freight_invoices; select apply_freight_invoice(gen_random_uuid());
reset role; select has_table_privilege('anon','freight_invoices','select'), has_function_privilege('anon','apply_freight_invoice(uuid)','execute');

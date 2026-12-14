-- the integrations list shows whether a connection sends for real (keeps the module gate of the original view)
create or replace view integration_v as select q.* from (select provider, account, connected_at, last_sync_at, synced, live from integration_conn where company_id = current_company() and auto_can_read()) q where not (select module_closed('crm'));

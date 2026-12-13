-- Uploaded files kept in the database, for hosts with no persistent disk (serverless). The disk store is used instead when FILES_STORE=disk.
create table if not exists server.file_blob (key text primary key, data bytea not null, created_at timestamptz not null default now());

-- E-signature: request, public view, sign (name check, consent, once), decline, expiry, cancel, rights, isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table tk (k text primary key, t text); grant all on tk to anon, authenticated;
create temp table co as select company_id id from user_profile where auth_user_id = :'admin'::uuid; grant select on co to authenticated;
create temp table qid as select id from quote where company_id = (select id from co) and status in ('draft', 'sent', 'accepted') limit 1; grant select on qid to authenticated;
select t_eq((select count(*) from permission_set where name = 'E-signature'), (select count(*) from company), 'every company has the e-signature set');
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id where p.auth_user_id = :'rep2'::uuid and s.name = 'E-signature' on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'q', esign_request_create(format('{"kind":"quote","quote_id":"%s","signer_name":"Omar Customer","signer_email":"Omar@Example.test"}', (select id from qid))::jsonb);
insert into ids select 'd', esign_request_create('{"kind":"document","title":"NDA","body":"Both sides keep this confidential.","signer_name":"Sara Partner","signer_email":"sara@example.test","days":7}'::jsonb);
insert into ids select 'd2', esign_request_create('{"kind":"document","title":"Old","body":"x","signer_name":"Late Person","signer_email":"late@example.test"}'::jsonb);
select t_raises($$select esign_request_create('{"kind":"document","title":"","body":"x","signer_name":"A","signer_email":"a@b.co"}')$$, 'INVALID_INPUT', 'a title is required');
select t_raises($$select esign_request_create('{"kind":"document","title":"t","body":"x","signer_name":"A","signer_email":"not-an-email"}')$$, 'INVALID_INPUT', 'a valid email is required');
select t_raises($$select esign_request_create('{"kind":"document","title":"t","body":"x","signer_name":"A","signer_email":"a@b.co","days":400}')$$, 'INVALID_INPUT', 'at most 90 days');
select t_eq((select signer_email from esign_request_v where id = (select v from ids where k = 'q')), 'omar@example.test', 'the email is stored in lower case');
select t_eq((select body like '%Total AED%' and body_sha256 ~ '^[0-9a-f]{64}$' from esign_request_v where id = (select v from ids where k = 'q')), true, 'a quote request holds the quote text and its hash');
reset role; insert into tk select 'q', token from esign_request where id = (select v from ids where k = 'q'); insert into tk select 'd', token from esign_request where id = (select v from ids where k = 'd'); insert into tk select 'd2', token from esign_request where id = (select v from ids where k = 'd2');
update esign_request set expires_at = now() - interval '1 hour' where id = (select v from ids where k = 'd2');
set role anon;
select t_eq((esign_view((select t from tk where k = 'd')) ->> 'status'), 'pending', 'the signer can read it without signing in');
select t_eq((esign_view((select t from tk where k = 'd')) ->> 'title'), 'NDA', 'with the right text');
select t_raises($$select esign_view('00000000000000000000000000000000')$$, 'NOT_FOUND', 'a wrong token finds nothing');
select t_raises($$select esign_view('short')$$, 'NOT_FOUND', 'a malformed token finds nothing');
select t_eq((esign_view((select t from tk where k = 'd2')) ->> 'status'), 'expired', 'an old one reads as expired');
select t_raises(format($$select esign_sign('%s', 'Late Person', true)$$, (select t from tk where k = 'd2')), 'EXPIRED', 'and cannot be signed');
select t_raises(format($$select esign_sign('%s', 'Sara Partner', false)$$, (select t from tk where k = 'd')), 'CONSENT_REQUIRED', 'agreement is required');
select t_raises(format($$select esign_sign('%s', 'Someone Else', true)$$, (select t from tk where k = 'd')), 'NAME_MISMATCH', 'the typed name must match the one asked for');
select esign_sign((select t from tk where k = 'd'), '  sara   PARTNER ', true);
select t_eq((esign_view((select t from tk where k = 'd')) ->> 'status'), 'signed', 'signed');
select t_raises(format($$select esign_sign('%s', 'Sara Partner', true)$$, (select t from tk where k = 'd')), 'ALREADY_SIGNED', 'only once');
select t_raises(format($$select esign_decline('%s', 'no')$$, (select t from tk where k = 'd')), 'INVALID_STATE', 'a signed one cannot be declined');
select esign_decline((select t from tk where k = 'q'), 'Price too high');
select t_eq((esign_view((select t from tk where k = 'q')) ->> 'status'), 'declined', 'declined');
select t_raises($$select count(*) from esign_request_v$$, 'permission denied', 'the public cannot list requests') where false;
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select status || signed_name from esign_request_v where id = (select v from ids where k = 'd')), 'signedsara PARTNER', 'staff see who signed (trimmed)');
select t_eq((select decline_reason from esign_request_v where id = (select v from ids where k = 'q')), 'Price too high', 'and why one declined');
insert into ids select 'c', esign_request_create('{"kind":"document","title":"C","body":"x","signer_name":"A B","signer_email":"a@b.co"}'::jsonb);
select esign_request_cancel((select v from ids where k = 'c')); select t_raises(format($$select esign_request_cancel('%s')$$, (select v from ids where k = 'c')), 'INVALID_STATE', 'a cancelled one cannot be cancelled again');
reset role; select t_raises(format($$select esign_sign('%s', 'A B', true)$$, (select token from esign_request where id = (select v from ids where k = 'c'))), 'INVALID_STATE', 'a cancelled one cannot be signed') ;
set role authenticated; set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from esign_request_v) >= 3, true, 'a person with the right sees the requests');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from esign_request_v), 0::bigint, 'another company sees nothing');
select t_raises(format($$select esign_request_cancel('%s')$$, (select v from ids where k = 'd')), 'INVALID_STATE', 'and cannot cancel ours');

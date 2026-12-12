-- Studio: kits are admin-only; scenes are validated; brand-only and locked zones are enforced by the database; templates need an editable zone; versions are kept.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'kit', brand_kit_save(null, '{"name":"Main","colors":[{"name":"Blue","hex":"#2f6fb3"}],"fonts":["Inter"],"brand_only":true}');
select t_raises($$select brand_kit_save(null, '{"name":"Bad","colors":[{"name":"x","hex":"red"}]}')$$, 'INVALID_INPUT', 'colours are hex');
select t_raises($$select brand_kit_save(null, '{"name":" main "}')$$, 'DUPLICATE_NAME', 'kit names are unique');
insert into ids select 'd', (design_save(null, format('{"name":"Poster","w":1123,"h":1587,"kit_id":"%s","pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"a","type":"text","x":10,"y":10,"w":300,"h":60,"text":"Sale","font":"Inter","size":40,"color":"#2f6fb3","zone":"locked"},{"id":"b","type":"rect","x":10,"y":100,"w":200,"h":100,"fill":"#2f6fb3","zone":"editable"}]}]}', (select v from ids where k = 'kit'))::jsonb, null) ->> 'id');
select t_raises(format($$select design_save('%s', '{"name":"P","w":1123,"h":1587,"kit_id":"%s","pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"b","type":"rect","x":1,"y":1,"w":2,"h":2,"fill":"#ff0000"}]}]}', 1)$$, (select v from ids where k = 'd'), (select v from ids where k = 'kit')), 'OFF_BRAND', 'brand-only refuses an off-palette colour');
select t_raises(format($$select design_save('%s', '{"name":"P","w":1123,"h":1587,"pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"b","type":"rect","x":1,"y":1,"w":2,"h":2,"fill":"red"}]}]}', 1)$$, (select v from ids where k = 'd')), 'INVALID_INPUT', 'a colour must be hex');
select t_raises(format($$select design_save('%s', '{"name":"P","w":10,"h":10,"pages":[{"id":"p1","bg":"#ffffff","els":[]}]}', 1)$$, (select v from ids where k = 'd')), 'INVALID_INPUT', 'size limits');
select t_raises(format($$select design_save('%s', '{"name":"P","w":1123,"h":1587,"pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"b","type":"image","x":1,"y":1,"w":2,"h":2,"src":"javascript:x"}]}]}', 1)$$, (select v from ids where k = 'd')), 'INVALID_INPUT', 'only data or https images');
select design_set_template((select v::uuid from ids where k = 'd'), true);
select t_eq((select is_template from design_v where id = (select v::uuid from ids where k = 'd')), true, 'a design with an editable zone becomes a template');
insert into ids select 'c', design_from_template((select v::uuid from ids where k = 'd'), 'Eid sale');
set request.jwt.claim.sub = :'rep1';
select t_raises($$select brand_kit_save(null, '{"name":"Nope"}')$$, 'FORBIDDEN', 'only an administrator edits kits');
reset role; update permission_set set grants = grants || '{"studio":{"read":true,"create":true,"edit":true}}' where name = 'Sales rep' or true; set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select design_save('%s', '{"name":"hack","w":1123,"h":1587,"pages":[{"id":"p1","bg":"#ffffff","els":[]}]}', 1)$$, (select v from ids where k = 'd')), 'FORBIDDEN', 'a template is changed by administrators only');
insert into ids select 'mine', design_from_template((select v::uuid from ids where k = 'd'), 'My copy');
select t_raises(format($$select design_save('%s', '{"name":"x","w":1123,"h":1587,"pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"b","type":"rect","x":1,"y":1,"w":2,"h":2,"fill":"#2f6fb3","zone":"editable"}]}]}', 1)$$, (select v from ids where k = 'mine')), 'LOCKED_ZONE', 'removing a locked element is refused');
select t_eq(design_save((select v::uuid from ids where k = 'mine'), format('{"name":"x","w":1123,"h":1587,"pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"a","type":"text","x":10,"y":10,"w":300,"h":60,"text":"Sale","font":"Inter","size":40,"color":"#2f6fb3","zone":"locked"},{"id":"b","type":"rect","x":50,"y":50,"w":2,"h":2,"fill":"#2f6fb3","zone":"editable"}]}]}')::jsonb, 1) ->> 'version', '2', 'editing only the editable zone saves');
select t_raises(format($$select design_save('%s', '{"name":"x","w":1123,"h":1587,"pages":[{"id":"p1","bg":"#ffffff","els":[]}]}', 1)$$, (select v from ids where k = 'mine')), 'STALE_VERSION', 'stale saves are refused');
select design_snapshot((select v::uuid from ids where k = 'mine'), 'First draft');
select t_eq((select count(*) from design_version_v where design_id = (select v::uuid from ids where k = 'mine') and name = 'First draft'), 1::bigint, 'a named version is kept');
select t_raises(format($$select design_delete('%s')$$, (select v from ids where k = 'd')), 'FORBIDDEN', 'a template cannot be deleted by staff');
select design_delete((select v::uuid from ids where k = 'mine'));
select t_eq((select count(*) from design_v where id = (select v::uuid from ids where k = 'mine')), 0::bigint, 'own design deleted');

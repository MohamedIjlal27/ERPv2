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
-- richer elements: shapes, gradients, shadows, text styles and filters pass; bad shape, number or colour is refused; brand-only covers the new colour fields
reset role; set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'free', design_save(null, '{"name":"Rich","w":1080,"h":1080,"pages":[{"id":"p1","bg":"#ffffff","bg2":"#222222","bga":45,"pat":"dots","patc":"#cccccc","els":[{"id":"s1","type":"shape","shape":"heart","x":1,"y":1,"w":100,"h":100,"fill":"#ff0000","fill2":"#0000ff","ga":90,"sh":12,"sy":6,"sc":"#000000"},{"id":"t1","type":"text","x":0,"y":0,"w":300,"h":60,"text":"Hi","curve":40,"ls":4,"italic":true,"color":"#111111","font":"Inter"},{"id":"i1","type":"image","x":0,"y":0,"w":50,"h":50,"src":"https://x.test/a.png","fg":100,"fbl":4}]}]}', null) ->> 'id';
select t_raises($$select design_save(null, '{"name":"B","w":1080,"h":1080,"pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"s","type":"shape","shape":"nope","x":1,"y":1,"w":10,"h":10}]}]}', null)$$, 'INVALID_INPUT', 'unknown shape');
select t_raises($$select design_save(null, '{"name":"B","w":1080,"h":1080,"pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"t","type":"text","x":1,"y":1,"w":10,"h":10,"curve":99999}]}]}', null)$$, 'INVALID_INPUT', 'number out of range');
select t_raises($$select design_save(null, '{"name":"B","w":1080,"h":1080,"pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"r","type":"rect","x":1,"y":1,"w":10,"h":10,"fill2":"blue"}]}]}', null)$$, 'INVALID_INPUT', 'gradient colour must be hex');
select t_raises(format($$select design_save(null, '{"name":"B","w":1080,"h":1080,"kit_id":"%s","pages":[{"id":"p1","bg":"#ffffff","els":[{"id":"r","type":"rect","x":1,"y":1,"w":10,"h":10,"fill":"#2f6fb3","fill2":"#ff0000"}]}]}', null)$$, (select v from ids where k = 'kit')), 'OFF_BRAND', 'gradient end colour is checked in brand-only kits');
-- review: the designer sends it, another administrator decides, editing an approved design puts it back to draft
reset role; set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'rv', design_save(null, '{"name":"Review me","w":1080,"h":1080,"pages":[{"id":"p1","bg":"#ffffff","els":[]}]}', null) ->> 'id';
select design_submit((select v::uuid from ids where k = 'rv'));
select t_raises(format($$select design_submit('%s')$$, (select v from ids where k = 'rv')), 'INVALID_STATE', 'already in review');
select t_raises(format($$select design_decide('%s', true, '')$$, (select v from ids where k = 'rv')), 'FORBIDDEN', 'the designer cannot approve');
set request.jwt.claim.sub = :'admin';
select t_raises(format($$select design_decide('%s', false, '')$$, (select v from ids where k = 'rv')), 'INVALID_INPUT', 'asking for changes needs a note');
select design_decide((select v::uuid from ids where k = 'rv'), false, 'Make the logo bigger');
select t_eq((select status from design_v where id = (select v::uuid from ids where k = 'rv')), 'changes_requested', 'changes requested');
set request.jwt.claim.sub = :'rep1';
select design_submit((select v::uuid from ids where k = 'rv'));
set request.jwt.claim.sub = :'admin'; select design_decide((select v::uuid from ids where k = 'rv'), true, 'Looks good');
select t_eq((select status from design_v where id = (select v::uuid from ids where k = 'rv')), 'approved', 'approved');
set request.jwt.claim.sub = :'rep1'; select design_save((select v::uuid from ids where k = 'rv'), '{"name":"Review me","w":1080,"h":1080,"pages":[{"id":"p1","bg":"#eeeeee","els":[]}]}', (select (design_save((select v::uuid from ids where k = 'rv'), '{"name":"Review me","w":1080,"h":1080,"pages":[{"id":"p1","bg":"#ffffff","els":[]}]}', (select version from design_v where id = (select v::uuid from ids where k = 'rv'))) ->> 'version')::int));
select t_eq((select status from design_v where id = (select v::uuid from ids where k = 'rv')), 'draft', 'editing an approved design puts it back to draft');

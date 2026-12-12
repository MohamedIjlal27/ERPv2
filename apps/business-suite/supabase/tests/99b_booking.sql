-- Booking: setup is admin-only; the slot engine honours shifts, time off, closures, buffers, resources and notice; double-booking is impossible; reschedule/cancel free the slot; waitlist offers go to the first to accept.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
create temp table day (d date); grant all on day to anon, authenticated;
insert into day select current_date + ((8 - extract(isodow from current_date)::int) % 7) + 7; -- a Monday, 7 to 13 days out
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select booking_service_save(null, '{"name_en":"x","duration_min":30}'::jsonb)$$, 'FORBIDDEN', 'only an administrator sets up services');
set request.jwt.claim.sub = :'admin';
select t_raises($$select booking_service_save(null, '{"name_en":"x","duration_min":33}'::jsonb)$$, 'INVALID_INPUT', 'durations are in 5-minute steps');
insert into ids select 'room', booking_resource_save(null, '{"name":"Room 1","capacity":1}');
insert into ids select 'svc', booking_service_save(null, format('{"name_en":"Haircut","name_ar":"قص","duration_min":30,"buffer_after_min":15,"price_fils":10000,"deposit_kind":"percent","deposit_value":20,"min_notice_min":60,"resource_id":"%s"}', (select v from ids where k = 'room'))::jsonb);
insert into ids select 'sA', booking_staff_save(null, '{"name":"Aisha"}', array[(select v::uuid from ids where k = 'svc')], '[{"weekday":1,"start_min":540,"end_min":720}]');
insert into ids select 'sB', booking_staff_save(null, '{"name":"Bilal"}', array[(select v::uuid from ids where k = 'svc')], '[{"weekday":1,"start_min":540,"end_min":720}]');
select t_raises($$select booking_staff_save(null, '{"name":"Z"}', '{}', '[{"weekday":1,"start_min":600,"end_min":600}]')$$, 'INVALID_INPUT', 'a shift must end after it starts');
-- the single room is the limit: only one booking at a time even with two staff
select t_eq((select count(distinct slot_at) from booking_slots((select v::uuid from ids where k = 'svc'), (select d from day), (select d from day), null)), 11::bigint, 'a 3 hour shift on a 15-minute grid gives 11 start times');
-- book 9:00
insert into ids select 'b1', booking_create(jsonb_build_object('service_id', (select v from ids where k = 'svc'), 'starts_at', (((select d from day)::timestamp + interval '9 hours') at time zone 'Asia/Dubai'), 'customer_name', 'Layla', 'customer_phone', '0501234567', 'customer_email', 'layla@example.ae', 'idempotency_key', 'k1'));
select t_eq((select v from ids where k = 'b1'), booking_create(jsonb_build_object('service_id', (select v from ids where k = 'svc'), 'starts_at', (((select d from day)::timestamp + interval '9 hours') at time zone 'Asia/Dubai'), 'customer_name', 'Layla', 'idempotency_key', 'k1'))::text, 'the same idempotency key returns the same booking');
select t_raises(format($$select booking_create('{"service_id":"%s","starts_at":"%s","customer_name":"Other"}')$$, (select v from ids where k = 'svc'), (((select d from day)::timestamp + interval '9 hours 15 minutes') at time zone 'Asia/Dubai')), 'SLOT_UNAVAILABLE', 'the room is busy through the clean-up buffer');
select t_eq((select deposit_fils from booking_v where id = (select v::uuid from ids where k = 'b1')), 2000::bigint, '20% deposit of AED 100 is AED 20');
select t_eq((select number ~ '^B-[0-9]{4}-[0-9]{6}$' from booking_v where id = (select v::uuid from ids where k = 'b1')), true, 'bookings are numbered');
-- closure and time off
select booking_closure_set((select d from day) + 7, 'Holiday', true);
select t_eq((select count(*) from booking_slots((select v::uuid from ids where k = 'svc'), (select d from day) + 7, (select d from day) + 7, null)), 0::bigint, 'a closed day has no slots');
insert into ids select 'off', booking_time_off_add((select v::uuid from ids where k = 'sA'), (select d from day), (select d from day), 'Leave');
select t_eq((select count(distinct slot_staff) from booking_slots((select v::uuid from ids where k = 'svc'), (select d from day), (select d from day), null)), 1::bigint, 'only the other staff member works on the day of leave');
-- waitlist: join through the public page, then cancel frees the slot and offers it
select booking_setting_save('{"slug":"salon-demo","enabled":true,"title_en":"Salon"}');
select t_raises($$select booking_setting_save('{"slug":"Bad Slug!","enabled":true}')$$, 'INVALID_INPUT', 'a slug is lowercase letters, digits and dashes');
reset role; set role anon;
select t_eq(jsonb_array_length(booking_public_catalog('salon-demo') -> 'services'), 1, 'the public page lists the service');
select t_raises($$select booking_public_catalog('nope')$$, 'NOT_FOUND', 'an unknown page is not found');
insert into ids select 'w', booking_waitlist_join('salon-demo', format('{"service_id":"%s","customer_name":"Noor","customer_email":"noor@example.ae","from_date":"%s","to_date":"%s"}', (select v from ids where k = 'svc'), (select d from day), (select d from day))::jsonb);
select t_raises($$select booking_waitlist_join('salon-demo', '{"customer_name":"x"}')$$, 'NOT_FOUND', 'a waitlist entry needs a service');
reset role;
select t_eq((select count(*) from email_event where kind = 'booking_confirmed' and to_email = 'layla@example.ae'), 1::bigint, 'a confirmation email is queued');
set role authenticated; set request.jwt.claim.sub = :'admin';
select booking_time_off_delete((select v::uuid from ids where k = 'off'));
select t_raises(format($$select booking_no_show('%s')$$, (select v from ids where k = 'b1')), 'TOO_EARLY', 'no-show only after the grace period');
select booking_cancel((select v::uuid from ids where k = 'b1'), 'customer asked');
select t_eq((select status from booking_v where id = (select v::uuid from ids where k = 'b1')), 'cancelled', 'cancelled');
select t_raises(format($$select booking_cancel('%s', '')$$, (select v from ids where k = 'b1')), 'INVALID_STATE', 'cannot cancel twice');
reset role;
select t_eq((select count(*) from booking_offer where status = 'offered'), 1::bigint, 'cancelling offered the freed slot to the waitlist');
insert into ids select 'tok', token from booking_offer where status = 'offered';
set role anon;
select t_eq((booking_offer_view((select v from ids where k = 'tok')) ->> 'status'), 'offered', 'the offer shows as open');
insert into ids select 'nb', booking_offer_accept((select v from ids where k = 'tok')) ->> 'token';
select t_raises(format($$select booking_offer_accept('%s')$$, (select v from ids where k = 'tok')), 'ALREADY_ACCEPTED', 'a second tap is told it was taken');
select t_eq((booking_public_view((select v from ids where k = 'nb')) ->> 'status'), 'confirmed', 'the accepted offer became a booking the customer can manage');
select t_raises($$select booking_public_view('zzz')$$, 'NOT_FOUND', 'bad link');
select booking_public_reschedule((select v from ids where k = 'nb'), (((select d from day)::timestamp + interval '10 hours') at time zone 'Asia/Dubai'));
select t_eq((booking_public_view((select v from ids where k = 'nb')) ->> 'starts_at')::timestamptz, (((select d from day)::timestamp + interval '10 hours') at time zone 'Asia/Dubai'), 'the customer moved it through the link');
select booking_public_cancel((select v from ids where k = 'nb'));
select t_eq((booking_public_view((select v from ids where k = 'nb')) ->> 'status'), 'cancelled', 'and cancelled it through the link');

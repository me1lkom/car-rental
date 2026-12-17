-- VELA. Демонстрационные данные для локальной базы после миграций.
-- Автопарк остаётся на месте. Повторный запуск не удаляет и не заменяет данные.
BEGIN;
SET LOCAL search_path = public;
SET LOCAL TIME ZONE 'Europe/Moscow';
DO $$
BEGIN
  IF EXISTS (SELECT FROM users) OR EXISTS (SELECT FROM rentals) THEN
    RAISE EXCEPTION 'Загрузка отменена. В базе уже есть пользователи или аренды.';
  END IF;
  IF (SELECT count(*) FROM cars WHERE car_id BETWEEN 1 AND 6 AND deleted_at IS NULL) <> 6 THEN
    RAISE EXCEPTION 'Сначала восстановите шесть автомобилей из fleet.sql';
  END IF;
END $$;

INSERT INTO extras (code, name, price, pricing_type) VALUES
 ('child_seat','Детское кресло',300,'per_day'),
 ('booster','Детский бустер',200,'per_day'),
 ('additional_driver','Дополнительный водитель',1000,'fixed'),
 ('delivery','Доставка автомобиля',5000,'fixed'),
 ('return_delivery','Возврат по адресу',5000,'fixed')
ON CONFLICT (code) DO NOTHING;

-- Используем последовательности PostgreSQL, чтобы старые токены не совпали с новыми ID.
INSERT INTO users (role_id,name,surname,email,phone,password_hash,created_at,blocked_at)
SELECT r.role_id,d.first_name,d.last_name,d.login || '@example.test',d.phone,d.hash,
       now() - (CASE WHEN login='new' THEN interval '1 day' ELSE interval '180 days' END),
       CASE WHEN login='blocked' THEN now()-interval '2 days' END
FROM (VALUES
  ('admin','Александр','Волков','admin','+70000000100','$2b$12$E569QbwLstnnppJYB/3hl.N7hBlTo5TQVKNorLtdoLXTvzhh5exCG'),
  ('manager','Мария','Лебедева','manager','+70000000101','$2b$12$spn8JmGXnDHtVlnigb6N1exdaHoLojozO9BhAfn5ccOa/.s0P9hCm'),
  ('client','Анна','Соколова','anna','+70000000102','$2b$12$zciqIEdnIvrT4XksHpRSLehKblu/KYth/L3/cUI9zgeiqzr0hzFuy'),
  ('client','Иван','Орлов','ivan','+70000000103','$2b$12$JvV23R4iNf6d797k5/sFWuQn9OvoU75VWL7iSH4vkRvAK9YJqPCeC'),
  ('client','София','Морозова','sofia','+70000000104','$2b$12$5bRHuyqD9hOI76xZA6SzjeOjltjNoNIQekroqFKBwjwILvRrx51Wa'),
  ('client','Олег','Павлов','oleg','+70000000105','$2b$12$y78EPebEwhSq04RRbNpiHuEwXercSpwL1cyklYnXX5U6CSBqVCAmu'),
  ('client','Вера','Кузнецова','vera','+70000000106','$2b$12$w3XVn90XoEgnkPGxDF/q6OSeRyXsP41k6YXdwAa4V.T7Go6fx8/5C'),
  ('client','Максим','Крылов','max','+70000000107','$2b$12$vqyL3YY4tcf0WL9V5PLKLeJN71Mv/kLquAhmV3FzY.Rq3JUfwqBPa'),
  ('client','Елена','Смирнова','new','+70000000108','$2b$12$ZWQDRrHupMfH5FCig1RKwe4v9S0Ywk3e5E1CvSEZS.hIyqgWMipVi'),
  ('client','Денис','Зайцев','blocked','+70000000109','$2b$12$az4fb7CBoDIhO.AuU8yhPOD9Gruq4isZoKWviSA5i96uDT2ag5Sd.')
) d(role,first_name,last_name,login,phone,hash) JOIN roles r ON r.name=d.role;

INSERT INTO favorite(user_id,car_id)
SELECT u.user_id,d.car_id FROM (VALUES
 ('anna',1),('anna',6),('anna',2),('ivan',4),('ivan',1),('sofia',6),
 ('oleg',2),('oleg',4),('vera',1),('vera',5),('max',6),('max',3)
) d(login,car_id) JOIN users u ON u.email=d.login||'@example.test';

-- Даты относительно дня импорта. Между поездками одной машины оставлен запас.
CREATE TEMP TABLE trips ON COMMIT DROP AS
SELECT nextval('rentals_rental_id_seq')::integer AS id, u.user_id, d.*, current_date + day_from AS starts,
       current_date + day_to AS ends,
       CASE WHEN state='pending_payment' THEN now()
            ELSE (current_date + least(day_from-4,-1) + time '11:00')::timestamptz END AS booked
FROM (VALUES
 (1,'ivan',1,-96,-92,'completed','child_seat'),
 (2,'sofia',2,-84,-82,'completed','delivery'),
 (3,'max',3,-77,-74,'completed',''),
 (4,'vera',4,-70,-63,'completed','additional_driver'),
 (5,'oleg',5,-60,-58,'completed',''),
 (6,'anna',6,-54,-52,'completed','delivery,return_delivery'),
 (7,'ivan',6,-49,-46,'completed',''),
 (8,'anna',2,-42,-37,'completed','booster'),
 (9,'oleg',1,-35,-32,'completed','return_delivery'),
 (10,'vera',6,-30,-24,'completed',''),
 (11,'max',4,-21,-17,'completed',''),
 (12,'anna',1,-12,-10,'completed','child_seat,delivery'),
 (13,'sofia',4,-8,-6,'completed',''),
 (14,'ivan',2,-2,2,'active','additional_driver'),
 (15,'anna',4,4,7,'confirmed','delivery,booster,return_delivery'),
 (16,'oleg',6,10,12,'pending','delivery'),
 (17,'anna',1,15,17,'pending_payment','child_seat'),
 (18,'max',2,-19,-16,'cancelled',''),
 (19,'sofia',1,-27,-25,'rejected','')
) d(num,login,car_id,day_from,day_to,state,codes)
JOIN users u ON u.email=d.login||'@example.test';

INSERT INTO rentals(rental_id,user_id,car_id,start_date,end_date,total_price,created_at,status_id,
                    hold_expires_at,delivery_address,delivery_time,return_address,return_time)
SELECT t.id,t.user_id,t.car_id,starts,ends,
       c.price_per_day*(ends-starts+1) + coalesce((
         SELECT sum(e.price * CASE WHEN pricing_type='per_day' THEN ends-starts+1 ELSE 1 END)
         FROM extras e WHERE e.code=ANY(string_to_array(t.codes,','))
       ),0), booked,s.status_id,
       CASE WHEN state='pending_payment' THEN booked + interval '15 minutes' END,
       CASE WHEN 'delivery'=ANY(string_to_array(codes,',')) THEN 'Москва, Тверская улица, 12' END,
       CASE WHEN 'delivery'=ANY(string_to_array(codes,',')) THEN time '10:00' END,
       CASE WHEN 'return_delivery'=ANY(string_to_array(codes,',')) THEN 'Москва, улица Остоженка, 6' END,
       CASE WHEN 'return_delivery'=ANY(string_to_array(codes,',')) THEN time '19:30' END
FROM trips t JOIN cars c USING(car_id) JOIN rental_statuses s ON s.code=t.state;

INSERT INTO rental_extras(rental_id,extra_id)
SELECT t.id,e.extra_id FROM trips t JOIN extras e ON e.code=ANY(string_to_array(t.codes,','));

-- Только локальные финальные состояния. Реальных платежей и ссылок на оплату нет.
INSERT INTO payments(rental_id,amount,status,paid_at,created_at,updated_at,external_payment_id)
SELECT t.id,r.total_price,CASE WHEN state='cancelled' THEN 'canceled' ELSE 'succeeded' END,
       CASE WHEN state<>'cancelled' THEN booked+interval '3 minutes' END,
       booked+interval '1 minute',booked+interval '3 minutes','mock-'||gen_random_uuid()
FROM trips t JOIN rentals r ON r.rental_id=t.id WHERE state<>'pending_payment';

INSERT INTO reviews(rental_id,rating,comment,status,moderated_by,moderated_at,reason_code,reason,created_at,updated_at,published_at)
SELECT t.id,d.stars,d.body,d.stage,CASE WHEN stage<>'pending' THEN m.user_id END,
       CASE WHEN stage<>'pending' THEN ends+time '18:00'+interval '1 day' END,
       CASE WHEN stage='rejected' THEN 'personal_data' WHEN stage='hidden' THEN 'off_topic' END,
       CASE WHEN stage='rejected' THEN 'Уберите контактные данные и отправьте отзыв повторно.'
            WHEN stage='hidden' THEN 'Текст не относится к автомобилю.' END,
       ends+time '12:00'+interval '1 day',
       ends+time '12:00'+CASE WHEN stage='pending' THEN interval '1 day' ELSE interval '30 hours' END,
       CASE WHEN stage IN ('published','hidden') THEN ends+time '16:00'+interval '1 day' END
FROM (VALUES
 (1,5,'Кресло уже было установлено. В салоне тихо даже на трассе.','published'),
 (2,4,'Машину привезли вовремя. На парковке очень помогли камеры.','published'),
 (3,4,'Удобный седан для города. Задним пассажирам хватило места.','published'),
 (4,5,'За неделю проехали почти тысячу километров. Багажник вместил все чемоданы.','published'),
 (5,5,'Комфортная подвеска, чистый салон. Получение заняло минут десять.','published'),
 (6,5,'Отличная динамика и удобная посадка. Забрали машину прямо у дома.','published'),
 (7,4,'В городе расход высокий, зато на шоссе ехать одно удовольствие.','published'),
 (8,4,'Понравилась машина, мой номер для связи +7 000 000-00-00.','rejected'),
 (9,3,'Всё работало, но сиденье водителя показалось жёстким.','pending'),
 (10,5,'Брала на выходные. Очень удобно настроить сиденье и зеркала под себя.','published'),
 (11,3,'Хотелось бы больше кафе рядом с офисом выдачи.','hidden'),
 (13,5,'Чистый салон, хорошая обзорность. С удовольствием возьму ещё раз.','pending')
) d(num,stars,body,stage) JOIN trips t USING(num)
JOIN users m ON m.email='manager@example.test';

-- События для журнала и истории заявки.
INSERT INTO audit_logs(actor_type,actor_id,actor_role,action,entity_type,entity_id,new_values,request_id,created_at)
SELECT 'user',t.user_id,'client','rental.created','rental',t.id,
       jsonb_build_object('car_id',t.car_id,'start_date',starts,'end_date',ends,'total_price',r.total_price,
         'extras',ARRAY(SELECT extra_id FROM rental_extras WHERE rental_id=t.id),'status','pending_payment'),
       gen_random_uuid(),booked FROM trips t JOIN rentals r ON r.rental_id=t.id;

INSERT INTO audit_logs(actor_type,action,entity_type,entity_id,old_values,new_values,request_id,created_at)
SELECT 'service','rental.paid','rental',t.id,'{"status":"payment_in_progress"}','{"status":"pending"}',
       gen_random_uuid(),p.paid_at FROM trips t JOIN payments p ON p.rental_id=t.id WHERE p.status='succeeded';

INSERT INTO audit_logs(actor_type,actor_id,actor_role,action,entity_type,entity_id,old_values,new_values,request_id,created_at)
SELECT 'user',m.user_id,'manager','rental.'||a.next_state,'rental',t.id,
       jsonb_build_object('status',a.prev_state),jsonb_build_object('status',a.next_state),gen_random_uuid(),a.at_time
FROM trips t JOIN users m ON m.email='manager@example.test'
CROSS JOIN LATERAL (VALUES
 ('pending','confirmed',booked+interval '15 minutes',state IN ('confirmed','active','completed')),
 ('confirmed','active',starts+time '10:00',state IN ('active','completed')),
 ('active','completed',ends+time '20:00',state='completed'),
 ('pending','rejected',booked+interval '20 minutes',state='rejected')
) a(prev_state,next_state,at_time,include_event) WHERE include_event;

COMMIT;

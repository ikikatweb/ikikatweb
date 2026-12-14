-- Motor yağı değerinde marka seçenekleri ALT ALTA.
-- Yan yana "/" ile yazılınca hücrede tek blok oluyor, hangi markanın nerede bittiği
-- okunmuyordu. Şartname ilk satırda kalıyor — hücre kapalıyken görünen o.
-- Boşluksuz "/" (ör. "API SN PLUS/SP") bozulmasın diye yalnız " / " değiştiriliyor.
update araclar a set bakim_elemanlari = (
  select jsonb_agg(
    case when lower(e->>'ad') like '%motor ya%'
         then jsonb_build_object('ad', e->>'ad', 'deger',
                replace(
                  replace(
                    replace(e->>'deger', '. Motor OM 471', E'\nMotor OM 471'),
                  ' — ', E'\n'),
                ' / ', E'\n'))
         else e end
    order by ord)
  from jsonb_array_elements(a.bakim_elemanlari) with ordinality t(e, ord)
)
where exists (select 1 from jsonb_array_elements(a.bakim_elemanlari) e
              where lower(e->>'ad') like '%motor ya%'
                and (e->>'deger' like '% — %' or e->>'deger' like '% / %'));

select plaka, (select e->>'deger' from jsonb_array_elements(bakim_elemanlari) e
               where lower(e->>'ad') like '%motor ya%' limit 1) as yag
  from araclar where plaka in ('35 GA 8108','60 BP 844') order by plaka;

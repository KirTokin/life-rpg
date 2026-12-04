-- Миграция БД: Life RPG 2.0 — тип записи 'act' (книги и чтение, свободные занятия и подходы, цели, привычки).
--   * данные события — в существующей колонке payload jsonb (вид события — payload.k);
--   * исправления — отдельные добавляемые события (read-fix, wo-set-fix): строки не редактируются,
--     поэтому upsert с ignoreDuplicates доставляет их на другие устройства без конфликтов.
-- Самодостаточна: включает колонки миграций 2026-11-15_care, 2026-11-16_leisure и 2026-11-16_planner.
-- Без этой миграции клиент 2.0 работает: записи 'act' хранятся на устройстве и уходят после неё.
-- Повторный запуск безопасен. RLS не меняется: политики «только свои строки» действуют и для новых записей.
begin;

-- Колонки прежних миграций (care, leisure, planner) — на случай, если какая-то из них не выполнялась
alter table public.log_entries add column if not exists care_id text;
alter table public.log_entries add column if not exists minutes integer;
alter table public.log_entries add column if not exists leisure_start bigint;
alter table public.log_entries add column if not exists leisure_end bigint;
alter table public.log_entries add column if not exists category text;
alter table public.log_entries add column if not exists payload jsonb;

alter table public.log_entries drop constraint if exists log_entries_type_check;
alter table public.log_entries add constraint log_entries_type_check
  check (type in ('quest', 'purchase', 'claim', 'care', 'leisure', 'plan', 'act'));

alter table public.log_entries drop constraint if exists entry_shape;
alter table public.log_entries add constraint entry_shape check (
  (payload is null or jsonb_typeof(payload) = 'object')
  and (
    (type = 'quest'
      and quest_id is not null and stat is not null
      and xp > 0 and (gold is null or gold >= 0))
    or
    (type = 'purchase'
      and reward_id is not null and cost > 0
      and (minutes is null or minutes > 0))
    or
    (type = 'claim'
      and achievement_id is not null and gold is not null and gold >= 0)
    or
    (type = 'care'
      and care_id is not null)
    or
    (type = 'leisure'
      and leisure_start is not null and leisure_end is not null
      and leisure_end > leisure_start
      and leisure_end - leisure_start <= 86400000
      and category is not null)
    or
    (type = 'plan'
      and payload is not null and payload ? 'op'
      and octet_length(payload::text) <= 65536)
    or
    (type = 'act'
      and payload is not null and payload ? 'k'
      and octet_length(payload::text) <= 65536)
  )
);

-- Проверка RLS: должно вернуть true (защита строк включена)
select relrowsecurity as rls_enabled from pg_class where oid = 'public.log_entries'::regclass;

commit;

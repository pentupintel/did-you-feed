-- Build 126: where a new barn's owner first came from (first-touch source).
-- Additive and nullable. No backfill, no policy changes. Existing barns stay NULL.
-- The app writes it once, when the owner's barn is created (barns_insert policy already
-- requires owner_id = auth.uid()). Shape, built in src/domain/signupSource.ts:
--   { "v": 1, "utm_source": "...", "utm_medium": "...", "utm_campaign": "...", "utm_content": "...",
--     "utm_term": "...", "fbclid": true|false, "src_btn": "home_hero", "src_ref": "m.facebook.com",
--     "referrer": "https://didyoufeed.com", "landing_path": "/", "landed_at": "<ISO time>" }
-- The raw fbclid value is never stored, only whether one was present.

alter table public.barns add column if not exists signup_source jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'barns_signup_source_shape') then
    alter table public.barns
      add constraint barns_signup_source_shape
      check (signup_source is null or (jsonb_typeof(signup_source) = 'object' and pg_column_size(signup_source) <= 2048));
  end if;
end $$;

comment on column public.barns.signup_source is
  'First-touch marketing source captured by the app at owner signup (utm_*, fbclid present yes/no, src_btn, src_ref, referrer origin, landing time). Build 126.';

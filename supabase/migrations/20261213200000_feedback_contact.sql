-- Did You Feed? Feedback: save an email or phone number so we can reply.
-- PREVIEW ONLY. Not applied. Run once in the SQL editor after Caroline approves.
-- Safe to run again. The app works before and after this runs: until the column exists,
-- the app saves the contact at the end of the message instead.

alter table public.feedback add column if not exists contact text;

alter table public.feedback drop constraint if exists feedback_contact_length;
alter table public.feedback
  add constraint feedback_contact_length check (contact is null or char_length(contact) <= 254);

select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'feedback'
order by ordinal_position;

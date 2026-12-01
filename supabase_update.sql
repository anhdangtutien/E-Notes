-- ========================================================
-- E-NOTES: FILE CẬP NHẬT DATABASE SUPABASE CLOUD
-- Dự án: https://supabase.com/dashboard/project/ybllgljenhwfcbjwspol/sql/new
-- ========================================================

-- 0. BẢNG LỚP HỌC (CLASSROOMS) & PHÂN QUYỀN (HIỆU TRƯỞNG / GIÁO VIÊN / HỌC SINH)
create table if not exists public.classrooms (
  id bigint primary key,
  name text not null,
  code text not null,
  description text,
  owner_email text not null,
  owner_name text,
  members jsonb default '[]'::jsonb,
  created_at text,
  updated_at text
);

-- 1. BẢNG BUỔI HỌC (SESSIONS — CON CỦA LỚP HỌC)
create table if not exists public.sessions (
  id bigint primary key,
  class_id bigint,
  session_number int not null,
  title text not null,
  date text not null,
  teacher text,
  goals text,
  notes text,
  owner_email text,
  participants jsonb default '[]'::jsonb,
  created_at text,
  updated_at text
);

-- Cập nhật bổ sung cột nếu bảng sessions đã tạo trước đó
alter table public.sessions add column if not exists class_id bigint;
alter table public.sessions add column if not exists owner_email text;
alter table public.sessions add column if not exists participants jsonb default '[]'::jsonb;

-- 2. BẢNG TỪ VỰNG (VOCABULARIES)
create table if not exists public.vocabularies (
  id bigint primary key,
  session_id bigint references public.sessions(id) on delete cascade,
  word text not null,
  ipa text,
  pos text,
  meaning text not null,
  example_en text,
  example_vi text,
  status text default 'learning',
  notes text,
  word_forms jsonb default '[]'::jsonb,
  created_at text
);

alter table public.vocabularies add column if not exists word_forms jsonb default '[]'::jsonb;

-- 3. BẢNG NGỮ PHÁP (GRAMMARS)
create table if not exists public.grammars (
  id bigint primary key,
  session_id bigint references public.sessions(id) on delete cascade,
  title text not null,
  structure text not null,
  explanation text not null,
  examples text not null,
  tips text,
  created_at text
);

-- 4. BẢNG HỒ SƠ NGƯỜI DÙNG GOOGLE (USERS — LƯU AVATAR, TÊN, MÃ KẾT BẠN)
create table if not exists public.users (
  email text primary key,
  id text,
  name text not null,
  avatar text,
  friend_code text,
  mini_notebook jsonb default '[]'::jsonb,
  highlights jsonb default '{}'::jsonb,
  updated_at text
);

alter table public.users add column if not exists mini_notebook jsonb default '[]'::jsonb;
alter table public.users add column if not exists highlights jsonb default '{}'::jsonb;

-- 5. BẢNG LỜI MỜI KẾT BẠN & DUYỆT KẾT BẠN (FRIEND REQUESTS: pending / accepted / rejected)
create table if not exists public.friend_requests (
  id text primary key,
  from_email text not null,
  from_name text,
  from_avatar text,
  from_code text,
  to_email text not null,
  to_name text,
  to_avatar text,
  to_code text,
  status text default 'pending',
  created_at text,
  updated_at text
);

-- 6. BẢNG BẠN BÈ CŨ (FRIENDS — GIỮ TƯƠNG THÍCH)
create table if not exists public.friends (
  id text primary key,
  user_email text not null,
  friend_name text not null,
  friend_email text,
  friend_code text,
  avatar text,
  created_at text
);

-- 7. BẢNG BÀI TẬP (EXERCISES: inline_choice / cloze_mcq / word_bank / mcq / fill_blank)
create table if not exists public.exercises (
  id bigint primary key,
  session_id bigint references public.sessions(id) on delete cascade,
  title text not null,
  description text,
  grammar_hint text,
  media_url text,
  type text not null default 'mcq',
  scoring_mode text not null default 'highest',
  time_limit_minutes int default 0,
  shuffle_questions boolean default false,
  passage text,
  word_bank jsonb default '[]'::jsonb,
  questions jsonb default '[]'::jsonb,
  created_by text,
  created_at text
);

alter table public.exercises add column if not exists time_limit_minutes int default 0;
alter table public.exercises add column if not exists shuffle_questions boolean default false;
alter table public.exercises add column if not exists grammar_hint text;
alter table public.exercises add column if not exists media_url text;

-- 8. BẢNG LỊCH SỬ LÀM BÀI & ĐIỂM SỐ (EXERCISE ATTEMPTS)
create table if not exists public.exercise_attempts (
  id text primary key,
  exercise_id bigint references public.exercises(id) on delete cascade,
  session_id bigint,
  user_email text not null,
  user_name text,
  user_avatar text,
  score int not null,
  total int not null,
  percentage int not null,
  attempt_number int not null default 1,
  duration_seconds int default 0,
  answers jsonb default '{}'::jsonb,
  submitted_at text not null
);

-- 5. CẬP NHẬT DỮ LIỆU CŨ: XÓA DẤU "|" VÀ XUỐNG DÒNG TOÀN BỘ NGỮ PHÁP
update public.grammars
set structure = replace(structure, ' | ', E'\n')
where structure like '%|%';

-- 6. PHÂN QUYỀN TRUY CẬP (ROW LEVEL SECURITY & POLICIES)
alter table public.users enable row level security;
alter table public.friend_requests enable row level security;
alter table public.classrooms enable row level security;
alter table public.sessions enable row level security;
alter table public.vocabularies enable row level security;
alter table public.grammars enable row level security;
alter table public.friends enable row level security;
alter table public.exercises enable row level security;
alter table public.exercise_attempts enable row level security;

drop policy if exists "Anon all users" on public.users;
drop policy if exists "Anon all friend_requests" on public.friend_requests;
drop policy if exists "Anon all classrooms" on public.classrooms;
drop policy if exists "Anon all sessions" on public.sessions;
drop policy if exists "Anon all vocabularies" on public.vocabularies;
drop policy if exists "Anon all grammars" on public.grammars;
drop policy if exists "Anon all friends" on public.friends;
drop policy if exists "Anon all exercises" on public.exercises;
drop policy if exists "Anon all exercise_attempts" on public.exercise_attempts;

create policy "Anon all users" on public.users for all using (true) with check (true);
create policy "Anon all friend_requests" on public.friend_requests for all using (true) with check (true);
create policy "Anon all classrooms" on public.classrooms for all using (true) with check (true);
create policy "Anon all sessions" on public.sessions for all using (true) with check (true);
create policy "Anon all vocabularies" on public.vocabularies for all using (true) with check (true);
create policy "Anon all grammars" on public.grammars for all using (true) with check (true);
create policy "Anon all friends" on public.friends for all using (true) with check (true);
create policy "Anon all exercises" on public.exercises for all using (true) with check (true);
create policy "Anon all exercise_attempts" on public.exercise_attempts for all using (true) with check (true);

-- 7. BẬT ĐỒNG BỘ REALTIME TỨC THÌ GIỮA CÁC THIẾT BỊ & TÀI KHOẢN
do $$ begin alter publication supabase_realtime add table public.users; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.friend_requests; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.classrooms; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.sessions; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.vocabularies; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.grammars; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.exercises; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.exercise_attempts; exception when duplicate_object then null; end $$;

-- 8. SUPABASE STORAGE BUCKET CHO FILE NGHE (.M4A / .MP3 / .MP4)
insert into storage.buckets (id, name, public)
values ('listening-media', 'listening-media', true)
on conflict (id) do update set public = true;

drop policy if exists "Public read listening-media" on storage.objects;
drop policy if exists "Anon upload listening-media" on storage.objects;
drop policy if exists "Anon update listening-media" on storage.objects;
drop policy if exists "Anon delete listening-media" on storage.objects;

create policy "Public read listening-media"
on storage.objects for select
using (bucket_id = 'listening-media');

create policy "Anon upload listening-media"
on storage.objects for insert
with check (bucket_id = 'listening-media');

create policy "Anon update listening-media"
on storage.objects for update
using (bucket_id = 'listening-media');

create policy "Anon delete listening-media"
on storage.objects for delete
using (bucket_id = 'listening-media');

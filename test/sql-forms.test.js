// The ways SQL lets you write the same statement. Every one must be judged right or listed as not
// checked: a statement about storage that scan cannot read never passes in silence (N222, N223).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DETECTORS, runOn } from '../src/scan/detectors.js';

// R: raised. N: listed as not checked. -: silent, because it is safe or not about storage.
const FORMS = [
 ['R', 'comment in the middle', `create policy /* files */ "a" -- x\n on storage.objects for select using (bucket_id = 'docs');`],
 ['R', "'image/*' opens no comment", `insert into storage.buckets (id, name, allowed_mime_types) values ('a','a',ARRAY['image/*']);\ncreate policy "a" on storage.objects for select using (true);\n/* end */`],
 ['R', "'--' inside a string", `create policy "a" on storage.objects for select using (name <> 'x--y');\ncreate policy "b" on public.t using (auth.uid() = owner);`],
 ['R', 'upper case', `CREATE POLICY A ON STORAGE.OBJECTS FOR SELECT USING (TRUE);`],
 ['R', 'spaces around the dot', `create policy a on storage . objects using (true);`],
 ['R', 'no space after the name', `create policy "a"on storage.objects using (true);`],
 ['R', 'alter policy', `alter policy "a" on storage.objects using (bucket_id = 'docs');`],
 ['-', 'alter policy tied', `alter policy "a" on storage.objects using (auth.uid() = owner);`],
 ['-', 'alter policy rename', `alter policy "a" on storage.objects rename to "b";`],
 ['N', 'alter policy to public', `alter policy "a" on storage.objects to public;`],
 ['R', 'search_path', `set search_path = storage, public;\ncreate policy a on objects using (true);`],
 ['-', 'own table called objects', `create policy a on objects using (true);`],
 ['R', 'dollar quotes', `do $do$ begin create policy "a" on storage.objects using (true); end $do$;`],
 ['R', 'execute with dollar quotes', `do $$ begin execute $q$create policy "a" on storage.objects using (true)$q$; end $$;`],
 ['R', 'execute with quotes', `do $$ begin execute 'create policy "a" on storage.objects using (bucket_id = ''docs'')'; end $$;`],
 ['R', "apostrophe in a dollar body", `comment on table x is $$it's$$;\ncreate policy "a" on storage.objects using (name <> ';');`],
 ['N', 'built by concatenation', `do $$ begin execute 'create policy ' || n || ' on storage.objects using (true)'; end $$;`],
 ['N', 'built by format', `do $$ begin execute format('create policy %I on %I.%I using (true)', n, 'storage', 'objects'); end $$;`],
 ['R', 'signed in only', `create policy a on storage.objects using (auth.uid() is not null);`],
 ['R', 'signed in only, select', `create policy a on storage.objects using (bucket_id = 'docs' and (select auth.uid()) is not null);`],
 ['R', 'auth.role authenticated', `create policy a on storage.objects using (auth.role() = 'authenticated');`],
 ['R', 'role in the token', `create policy a on storage.objects using (auth.jwt() ->> 'role' = 'authenticated');`],
 ['R', 'role in the token, in parentheses', `create policy a on storage.objects using ((auth.jwt() ->> 'role') = 'authenticated' and bucket_id = 'docs');`],
 ['R', 'uid as text', `create policy a on storage.objects using (auth.uid()::text is not null);`],
 ['R', 'uid not empty', `create policy a on storage.objects using (coalesce(auth.uid()::text, '') <> '');`],
 ['R', 'role setting', `create policy a on storage.objects using (current_setting('request.jwt.claim.role', true) = 'authenticated');`],
 ['R', 'uid equal to itself', `create policy a on storage.objects using (auth.uid() = auth.uid());`],
 ['-', 'one role', `create policy a on storage.objects using ((auth.jwt() ->> 'role') = 'admin');`],
 ['-', 'one user', `create policy a on storage.objects using (auth.uid() = '7d1b0c1e-0000-4000-8000-000000000000');`],
 ['-', 'uid in a column', `create policy a on storage.objects using (auth.uid()::text = any(shared_with));`],
 ['-', 'uid passed to a function', `create policy a on storage.objects using (public.is_member(auth.uid()));`],
 ['-', 'folder by path', `create policy a on storage.objects using (name like auth.uid()::text || '/%');`],
 ['R', 'using open, check tied', `create policy a on storage.objects for all using (true) with check (auth.uid() = owner);`],
 ['R', 'using tied, check open, all', `create policy a on storage.objects for all using (auth.uid() = owner) with check (bucket_id = 'docs');`],
 ['-', 'update as in the Supabase docs', `create policy a on storage.objects for update using ((select auth.uid()) = owner_id) with check (bucket_id = 'docs');`],
 ['N', 'or with an open side', `create policy a on storage.objects using (auth.uid() = owner or bucket_id = 'docs');`],
 ['N', 'or inside and', `create policy a on storage.objects using (bucket_id = 'docs' and (auth.uid() = owner or true));`],
 ['-', 'or with both sides tied', `create policy a on storage.objects using (auth.uid() = owner or (auth.jwt() ->> 'role') = 'admin');`],
 ['R', 'service_role and others', `create policy a on storage.objects to service_role, authenticated using (true);`],
 ['-', 'service_role only', `create policy a on storage.objects to service_role using (true);`],
 ['N', 'folder without the user', `create policy a on storage.objects using ((storage.foldername(name))[1] = 'shared');`],
 ['-', 'folder of the user', `create policy a on storage.objects using ((storage.foldername(name))[1] = (select auth.uid())::text);`],
 ['N', 'exists without the user', `create policy a on storage.objects using (exists (select 1 from public.docs d where d.path = name));`],
 ['N', 'exists that calls a project function', `create policy a on storage.objects using (exists (select 1 from public.docs d where public.is_member(d.team)));`],
 ['-', 'exists with the user', `create policy a on storage.objects using (exists (select 1 from public.members m where m.user_id = auth.uid()));`],
 ['R', 'row level security off', `alter table storage.objects disable row level security;`],
 ['-', 'restrictive', `create policy a on storage.objects as restrictive using (bucket_id = 'docs');`],
 ['R', 'semicolon in a string', `create policy a on storage.objects using (name <> 'a;b' and bucket_id = 'docs');`],
 ['-', 'semicolon in a string, tied', `create policy a on storage.objects using (name <> 'a;b' and auth.uid() = owner);`],
 ['-', 'another table', `create policy a on public.docs using (true);`],
 ['R', 'bucket after an array', `insert into storage.buckets (id, name, allowed_mime_types, public) values ('a','a',ARRAY['image/png','image/jpeg'],true);`],
 ['R', 'bucket after now()', `insert into storage.buckets (id, name, created_at, public) values ('a','a',now(),true);`],
 ['R', 'bucket select', `insert into storage.buckets (id, name, public) select 'a','a',true where not exists (select 1);`],
 ['R', "bucket 'true'", `insert into storage.buckets (id, name, public) values ('a','a','true'::boolean);`],
 ['N', 'bucket variable', `insert into storage.buckets (id, name, public) values ('a','a',is_public);`],
 ['N', 'bucket without columns', `insert into storage.buckets values ('a','a',null,now(),now(),true);`],
 ['N', 'bucket copy', `COPY "storage"."buckets" ("id", "name", "public") FROM stdin;`],
 ['R', 'bucket on conflict', `insert into storage.buckets (id, name) values ('a','a') on conflict (id) do update set public = true;`],
 ['-', 'bucket on conflict excluded', `insert into storage.buckets (id, name, public) values ('a','a',false) on conflict (id) do update set public = excluded.public;`],
 ['R', 'bucket update, not first', `update storage.buckets set name = 'x', public = true where id = 'a';`],
 ['R', 'bucket update alias', `update storage.buckets as b set public = true;`],
 ['-', 'bucket update private', `update storage.buckets set public = false;`],
 ['R', 'bucket search_path', `set search_path to storage;\ninsert into buckets (id, name, public) values ('a','a',true);`],
 ['-', 'bucket private', `insert into storage.buckets (id, name, public) values ('a','a',false);`],
 ['-', 'bucket no public column', `insert into storage.buckets (id, name) values ('a','a');`],
 ['N', 'bucket from values alias', `insert into storage.buckets (id, name, public) select * from (values ('a','a',true)) v;`],
 ['-', 'apostrophe in a dollar body, tied', `comment on table x is $$it's$$;\ncreate policy a on storage.objects using (name <> 'a;b' and auth.uid() = owner);`],
 ['N', 'too nested to read', `create policy a on storage.objects using (${'('.repeat(30)}auth.uid() = owner or true${')'.repeat(30)});`],
 ['R', 'after a comment that never closes', `select 1 /* x\n;create policy a on storage.objects using (true);`],
];

const sqlRules = DETECTORS.filter((d) => d.kinds.includes('sql'));
const hitsOf = (text) => sqlRules.flatMap((d) => runOn(d.run, { rel: 'x.sql', kind: 'sql', text }).hits);
for (const [want, name, sql] of FORMS) test(`SQL form: ${name}`, () => {
  const hits = hitsOf(sql);
  assert.equal(hits.some((h) => !h.notChecked) ? 'R' : hits.length ? 'N' : '-', want, JSON.stringify(hits));
});

test('a hostile SQL file is read in bounded time', () => {
  const P = 'create policy a on storage.objects '; const rep = (u) => u.repeat(Math.ceil(400_000 / u.length));
  const files = {
    layers: rep(`${P}using (${'('.repeat(9000)}auth.uid() is not null${')'.repeat(9000)});`),
    builtAtRunTime: rep('create policy x || storage '), conflicts: `insert into storage.buckets (id, public) values (1) ${rep('on conflict do update ')}`,
    spaces: `update storage.buckets set public = x${' '.repeat(400_000)}y`, ors: rep(`${P}using (${'(a or '.repeat(2500)}b${')'.repeat(2500)});`),
  };
  for (const [name, text] of Object.entries(files)) { const start = performance.now(); hitsOf(text); const ms = performance.now() - start; assert.ok(ms < 5000, `${name}: ${Math.round(ms)} ms`); }
});

test('the reason names what the policy depends on, and exists is not a function', () => {
  const why = (cond) => hitsOf(`create policy a on storage.objects using (${cond});`)[0].notChecked;
  assert.match(why('exists (select 1 from public.docs d where d.path = name)'), /depends on the policies of that table/);
  assert.match(why('exists (select 1 from public.docs d where public.is_member(d.team))'), /depends on public\.is_member, whose body/);
});

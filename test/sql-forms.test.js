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
 ['-', 'path is the user', `create policy a on storage.objects using (name = auth.uid()::text);`],
 ['-', 'path starts with the user', `create policy a on storage.objects using (starts_with(name, auth.uid()::text));`],
 ['-', 'user in the path', `create policy a on storage.objects using (position(auth.uid()::text in name) = 1);`],
 ['-', 'admin claim', `create policy a on storage.objects using ((auth.jwt() ->> 'is_admin')::boolean);`],
 ['-', 'admin claim, coalesce and app_metadata', `create policy a on storage.objects using (coalesce((auth.jwt() -> 'app_metadata' ->> 'is_admin')::boolean, false));`],
 ['-', 'admin claim is true', `create policy a on storage.objects using ((auth.jwt() ->> 'is_admin')::boolean is true);`],
 ['-', 'admin setting', `create policy a on storage.objects using (current_setting('app.is_admin', true)::boolean);`],
 ['N', 'claim by path', `create policy a on storage.objects using ((auth.jwt() #>> '{app_metadata,team}') is not null);`],
 ['-', 'uid equal to id', `create policy a on storage.objects using (id = auth.uid());`],
 ['R', 'sub is not null', `create policy a on storage.objects using ((auth.jwt() ->> 'sub') is not null);`],
 ['R', 'cast with as', `create policy a on storage.objects using (cast(auth.uid() as text) <> '');`],
 ['R', 'claims setting', `create policy a on storage.objects using ((current_setting('request.jwt.claims', true)::json ->> 'role') = 'authenticated');`],
 ['N', 'claim scan does not know', `create policy a on storage.objects using ((auth.jwt() ->> 'plan') is not null);`],
 ['N', 'unknown claim is false', `create policy a on storage.objects using ((auth.jwt() ->> 'is_banned')::boolean is false);`],
 ['N', 'unknown setting is not null', `create policy a on storage.objects using (current_setting('app.user_id', true) is not null);`],
 ['N', 'unknown claim, true by default', `create policy a on storage.objects using (coalesce((auth.jwt() ->> 'is_admin')::boolean, true));`],
 ['-', 'unknown claim equal to a column', `create policy a on storage.objects using ((auth.jwt() ->> 'org_id') = (storage.foldername(name))[1]);`],
 ['-', 'unknown claim equal to a value', `create policy a on storage.objects using ((auth.jwt() ->> 'is_admin') = 'true');`],
 ['R', 'anyone not anonymous', `create policy a on storage.objects using ((select (auth.jwt() ->> 'is_anonymous')::boolean) is false);`],
 ['R', 'anyone not anonymous, as text', `create policy a on storage.objects using ((auth.jwt() ->> 'is_anonymous') = 'false');`],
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

// The policies of Supabase's own documentation, read on 19 December 2026 (storage: access control,
// ownership, helper functions, custom roles, quickstart; database: row level security; auth: MFA and
// anonymous sign-ins). Those written there for another table are put on storage.objects here.
const on = (rest) => `create policy "p" on storage.objects ${rest};`;
for (const [want, sql] of [
  ['-', on("for insert to authenticated with check ( bucket_id = 'b' and (storage.foldername(name))[1] = (select auth.jwt()->>'sub') )")],
  ['-', on("for select to authenticated using ( bucket_id = 'b' and (select auth.jwt()->>'sub') = owner_id )")],
  ['-', on('for delete to authenticated using ( owner_id = (select auth.uid()::text) )')],
  ['-', on("for select to authenticated using ( storage.allow_only_operation('object.list') and owner_id = (select auth.uid()::text) )")],
  ['-', on("for select to authenticated using ( storage.allow_any_operation(ARRAY[ 'object.list', 'storage.object.get_authenticated' ]) and owner_id = (select auth.uid()::text) )")],
  ['-', on('for select to authenticated using ( (select auth.uid()) = user_id )')],
  ['-', on('for update to authenticated using ( (select auth.uid()) = user_id ) -- checks the existing row\n with check ( (select auth.uid()) = user_id )')],
  ['-', on('for select to authenticated using ( (select auth.uid()) in (buyer_id, seller_id) )')],
  ['-', on("to authenticated using ( team_id = any ( array( select (jsonb_array_elements_text((select auth.jwt()) -> 'app_metadata' -> 'teams'))::uuid ) ) )")],
  ['-', on("to authenticated using ( exists ( select 1 from roles_table where (select auth.uid()) = user_id and role = 'good_role' ) )")],
  ['-', on('for select to authenticated using ( exists ( select 1 from list_members m where m.list_id = lists.id and m.user_id = (select auth.uid()) ) )')],
  ['-', on("as restrictive to authenticated using ((select auth.jwt()->>'aal') = 'aal2')")],
  ['-', on("as restrictive -- very important!\n to authenticated using (array[(select auth.jwt()->>'aal')] <@ ( select case when created_at >= '2022-12-12T00:00:00Z' then array['aal2'] else array['aal1', 'aal2'] end as aal from auth.users where (select auth.uid()) = id))")],
  ['N', on('to authenticated using ( (select private.has_good_role()) )')], ['N', on('for select to authenticated using ( id in (select private.user_list_ids()) )')],
  ['N', on("for select to manager using ( bucket_id = 'teams' )")], ['N', on("for select to public using ( storage.filename(name) = 'favicon.ico' )")],
  ['N', on("for insert to authenticated with check ( (storage.foldername(name))[1] = 'private' )")], ['N', on('using ( auth.uid() is null or auth.uid() = user_id )')],
  ['R', on("for select using ( bucket_id = 'public' )")], ['R', on("for insert to authenticated with check ( bucket_id = 'b' )")], ['R', on("for insert to authenticated with check ( bucket_id = 'cats' and storage.extension(name) = 'png' )")],
  ['R', on('for select to authenticated, anon using ( true )')], ['R', on("for select to manager, authenticated using ( bucket_id = 'teams' )")],
  ['-', 'create policy "Anyone can read announcements" on public.announcements for select to anon, authenticated using ( true );'],
]) test(`Supabase documentation: ${sql.slice(38, 130).replace(/\s+/g, ' ')}`, () => {
  const hits = hitsOf(sql);
  assert.equal(hits.some((h) => !h.notChecked) ? 'R' : hits.length ? 'N' : '-', want, JSON.stringify(hits));
});

// N236. Supabase's documentation on row level security says user_metadata "can be modified by authenticated end users".
for (const [want, name, using, to = ''] of [
  ['R', 'admin flag', `((auth.jwt() -> 'user_metadata' ->> 'is_admin')::boolean)`],
  ['R', 'team equal to the folder', `((auth.jwt() -> 'user_metadata' ->> 'team') = (storage.foldername(name))[1])`],
  ['R', 'inside select', `((select auth.jwt() -> 'user_metadata' ->> 'role') = 'admin')`],
  ['R', 'by path', `((auth.jwt() #>> '{user_metadata,role}') = 'admin')`],
  ['R', 'from the claims setting', `((current_setting('request.jwt.claims', true)::jsonb -> 'user_metadata' ->> 'role') = 'admin')`],
  ['R', 'or the owner', `(owner = auth.uid() or (auth.jwt() -> 'user_metadata' ->> 'role') = 'admin')`],
  ['R', 'with the bucket', `(bucket_id = 'b' and (auth.jwt() -> 'user_metadata' ->> 'role') = 'admin')`],
  ['R', 'coalesce with app_metadata', `(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', auth.jwt() -> 'user_metadata' ->> 'role') = 'admin')`],
  ['R', 'its own copy of the id', `(auth.uid()::text = (auth.jwt() -> 'user_metadata' ->> 'sub'))`],
  ['R', 'column of auth.users', `(exists (select 1 from auth.users u where u.id = auth.uid() and u.raw_user_meta_data ->> 'role' = 'admin'))`],
  ['-', 'and the owner', `(owner = auth.uid() and (auth.jwt() -> 'user_metadata' ->> 'role') = 'editor')`],
  ['-', 'a query that looks for the user', `(exists (select 1 from members m where m.user_id = auth.uid() and m.team = auth.jwt() -> 'user_metadata' ->> 'team'))`],
  ['-', 'app_metadata', `((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')`],
  ['-', 'app column of auth.users', `(exists (select 1 from auth.users u where u.id = auth.uid() and u.raw_app_meta_data ->> 'role' = 'admin'))`],
  ['N', 'and a function of the project', `(public.ok(name) and (auth.jwt() -> 'user_metadata' ->> 'role') = 'editor')`],
  ['N', 'a role of the project', `((auth.jwt() -> 'user_metadata' ->> 'role') = 'admin')`, 'to manager '],
  ['-', 'service_role', `((auth.jwt() -> 'user_metadata' ->> 'role') = 'admin')`, 'to service_role '],
]) test(`user_metadata: ${name}`, () => {
  const hits = hitsOf(`create policy a on storage.objects ${to}using ${using};`);
  assert.equal(hits.some((h) => !h.notChecked) ? 'R' : hits.length ? 'N' : '-', want, JSON.stringify(hits));
  if (want === 'R') assert.match(hits[0].evidence, /user_metadata, which users can change themselves/);
});

// N237: conditions almost everyone meets, and a yes or no turned around.
for (const [want, using] of [
  ['N', `(auth.jwt() ->> 'is_banned')::boolean = false`],
  ['N', `(auth.jwt() ->> 'is_banned')::boolean <> true`],
  ['N', `(auth.jwt() ->> 'is_banned')::boolean != true`],
  ['N', `(auth.jwt() ->> 'is_banned')::boolean is distinct from true`],
  ['N', `(auth.jwt() ->> 'is_admin')::boolean in (true, false)`],
  ['N', `coalesce(auth.jwt() ->> 'is_admin', 'true')::boolean`],
  ['N', `(auth.jwt() ->> 'is_banned') = 'false'`],
  ['N', `(auth.jwt() ->> 'is_banned') <> 'true'`],
  ['N', `(auth.jwt() ->> 'plan') <> 'banned'`],
  ['N', `(auth.jwt() ->> 'plan') not in ('banned', 'none')`],
  ['N', `not ((auth.jwt() ->> 'plan') = 'banned')`],
  ['-', `(auth.jwt() ->> 'is_admin')::boolean = true`],
  ['-', `coalesce(auth.jwt() ->> 'is_admin', 'false')::boolean`],
  ['-', `coalesce(auth.jwt() ->> 'is_admin', 'false') = 'true'`],
  ['-', `(auth.jwt() ->> 'is_admin')::boolean <> false`],
  ['-', `(auth.jwt() ->> 'plan') in ('pro', 'team')`],
  ['-', `(auth.jwt() ->> 'plan') is not distinct from 'pro'`],
  ['-', `(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'`],
  ['-', `(select auth.jwt() -> 'app_metadata' ->> 'is_admin')::boolean`],
  ['R', `(auth.jwt() ->> 'email_verified')::boolean`],
  ['R', `(auth.jwt() ->> 'phone_verified') = 'true'`],
  ['R', `(auth.jwt() ->> 'role') != 'service_role'`],
  ['R', `auth.role() <> 'service_role'`],
  ['R', `(auth.jwt() ->> 'aal') = 'aal1'`],
  ['R', `(auth.jwt() ->> 'aal') <> 'aal2'`],
  ['R', `(auth.jwt() -> 'app_metadata' ->> 'provider') = 'email'`],
  ['R', `(auth.jwt() #>> '{app_metadata,provider}') = 'email'`],
  ['R', `(auth.jwt() ->> 'email') like '%'`],
  ['R', `(auth.jwt() ->> 'email') <> 'a@b.c'`],
  ['-', `(auth.jwt() ->> 'aal') = 'aal2'`],
  ['-', `(auth.jwt() ->> 'aal') <> 'aal1'`],
  ['-', `(auth.jwt() -> 'app_metadata' ->> 'provider') = 'sso:4f2'`],
  ['-', `(auth.jwt() ->> 'email') like '%@acme.com'`],
  ['-', `(auth.jwt() ->> 'role') = 'service_role'`],
  ['-', `auth.role() = 'service_role'`],
  ['-', `(auth.jwt() ->> 'org') <> name`],
  ['R', `(auth.jwt() ->> 'email_verified')::boolean and bucket_id = 'b'`],
  ['-', `(auth.jwt() ->> 'email_verified')::boolean and owner = auth.uid()`],
]) test(`who meets it: ${using}`, () => {
  const hits = hitsOf(`create policy a on storage.objects using (${using});`);
  assert.equal(hits.some((h) => !h.notChecked) ? 'R' : hits.length ? 'N' : '-', want, JSON.stringify(hits));
});

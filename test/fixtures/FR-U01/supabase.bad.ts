export async function link(path: string) {
  const { data } = await supabase.storage.from('docs').createSignedUrl(path, 60 * 60 * 24 * 30);
  return data?.signedUrl;
}

import useSWR from 'swr';

// Browser code: the default changes what the page shows; the server answers by its own check.
export default function useWorkspace(slug: string) {
  const {
    data: workspace,
    error,
  } = useSWR<Workspace>(`/api/workspaces/${slug}`, fetcher);
  return { ...workspace, role: (workspace?.users && workspace.users[0].role) || 'member' };
}

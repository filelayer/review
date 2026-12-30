// The app's own model has a makePublic method (cold pass, 30 Dec 2026): no storage is touched.
export const actions = {
  'make-public': { execute: (shouldSync?: boolean) => page.makePublic({ shouldSync }) },
};

// The gallery's categories, the selected one, and the projects for it.
//
// The projects themselves are listed in projects.js.

import { TUNNEL_PROJECTS } from "./projects.js";

export { TUNNEL_PROJECTS };

export const WORK_CATEGORIES = [
  { id: "packaging", label: "Packaging" },
  { id: "websites", label: "Websites" },
];

export const DEFAULT_CATEGORY = WORK_CATEGORIES[0].id;

export function projectsFor(projects, category) {
  return projects.filter((project) => project.category === category);
}

/**
 * A tiny store for the selected category, shaped for React's
 * useSyncExternalStore: subscribe(listener) -> unsubscribe, get(), set(id).
 */
export function createCategoryStore(initial = DEFAULT_CATEGORY) {
  let current = initial;
  const listeners = new Set();
  return {
    get: () => current,
    set(id) {
      if (id === current || !WORK_CATEGORIES.some((c) => c.id === id)) return;
      current = id;
      listeners.forEach((listener) => listener(current));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

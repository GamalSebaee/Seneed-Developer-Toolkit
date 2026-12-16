// What to do when a project has no approved rules yet. Used in the limitations and in the report for people.
export const SETUP_STEPS = {
  missing: 'Run /seneed:init, read the rules it proposes, approve them with /seneed:config approve, and merge the .seneed folder.',
  proposed: 'Read .seneed/standards.yaml, approve it with /seneed:config approve, and merge it.',
  not_in_base: 'Merge the .seneed folder into the base branch first.',
};

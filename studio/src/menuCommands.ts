/** Ids the native menu bar sends as `menu-command` events. Kept in step with src-tauri/src/app_menu.rs (a Rust test checks it). */
export const MENU_COMMANDS = [
  'appearance', 'new-draft', 'projects', 'open-project', 'new-project', 'project-settings',
  'open-github', 'github-actions', 'export-manuscript', 'publish-book', 'reveal-source',
  'find-in-manuscript', 'toggle-sidebar', 'go-to-scene', 'go-to-file', 'all-commands', 'source-files',
  'ask-heinlein', 'ai-connections', 'reviewers', 'keyboard-shortcuts', 'first-story',
] as const;
export type MenuCommand = typeof MENU_COMMANDS[number];
export function isMenuCommand(id: unknown): id is MenuCommand { return typeof id === 'string' && (MENU_COMMANDS as readonly string[]).includes(id); }
/** Menu commands that may run while another Studio window (dialog) is open, because they only open or close their own. */
export const MENU_COMMANDS_OVER_DIALOGS: ReadonlySet<MenuCommand> = new Set<MenuCommand>(['appearance', 'keyboard-shortcuts']);

#![cfg_attr(not(target_os = "macos"), allow(dead_code))]
//! The native macOS menu bar. Each Studio item sends its id to the window as a
//! `menu-command` event; the window runs the same action as the matching in-window
//! button, so the menu bar and the window never disagree about what an action does.
//!
//! Shortcuts listed here already exist in the window. The web view sees a key press
//! before the menu does, so a shortcut the window handles runs once, in the window.
use tauri::menu::{
    AboutMetadata, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// Event the window listens for. The payload is one of the ids in [`COMMANDS`].
pub const MENU_EVENT: &str = "menu-command";
/// Kept as its own event so older builds of the window keep working.
pub const CHECK_FOR_UPDATES: &str = "check-for-updates";

/// One Studio menu item: id sent to the window, plain label, optional shortcut.
pub struct Command {
    pub id: &'static str,
    pub label: &'static str,
    pub shortcut: Option<&'static str>,
}

const fn cmd(id: &'static str, label: &'static str, shortcut: Option<&'static str>) -> Command {
    Command {
        id,
        label,
        shortcut,
    }
}

pub const APPEARANCE: Command = cmd("appearance", "Appearance…", Some("CmdOrCtrl+Comma"));
pub const NEW_DRAFT: Command = cmd("new-draft", "New Draft", Some("CmdOrCtrl+N"));
pub const PROJECTS: Command = cmd("projects", "Projects…", None);
pub const OPEN_PROJECT: Command = cmd("open-project", "Open Folder…", Some("CmdOrCtrl+O"));
pub const NEW_PROJECT: Command = cmd("new-project", "New Project…", None);
pub const PROJECT_SETTINGS: Command = cmd("project-settings", "Project Settings…", None);
pub const OPEN_GITHUB: Command = cmd("open-github", "Open GitHub Project…", None);
pub const GITHUB_ACTIONS: Command = cmd("github-actions", "GitHub Actions…", None);
pub const EXPORT: Command = cmd("export-manuscript", "Export Manuscript…", None);
pub const PUBLISH: Command = cmd("publish-book", "Publish Book…", None);
pub const REVEAL: Command = cmd("reveal-source", "Show Source Folder in Finder", None);
pub const FIND: Command = cmd(
    "find-in-manuscript",
    "Find in Manuscript…",
    Some("CmdOrCtrl+Shift+F"),
);
pub const SIDEBAR: Command = cmd(
    "toggle-sidebar",
    "Show or Hide Sidebar",
    Some("CmdOrCtrl+Backslash"),
);
pub const GO_TO_SCENE: Command = cmd("go-to-scene", "Go to Scene…", Some("CmdOrCtrl+K"));
pub const GO_TO_FILE: Command = cmd("go-to-file", "Go to File…", Some("CmdOrCtrl+P"));
pub const ALL_COMMANDS: Command = cmd("all-commands", "All Commands…", Some("CmdOrCtrl+Shift+P"));
pub const SOURCE_FILES: Command = cmd("source-files", "Source Files", None);
pub const ASK: Command = cmd("ask-heinlein", "Ask Heinlein", Some("CmdOrCtrl+J"));
pub const AI_CONNECTIONS: Command = cmd("ai-connections", "AI Connections…", None);
pub const REVIEWERS: Command = cmd("reviewers", "Reviewers…", None);
pub const SHORTCUTS: Command = cmd(
    "keyboard-shortcuts",
    "Keyboard Shortcuts",
    Some("CmdOrCtrl+Slash"),
);
pub const FIRST_STORY: Command = cmd("first-story", "First Story Guide", None);

/// Every Studio command in the menu bar, for tests and the window's own list.
pub const COMMANDS: &[&Command] = &[
    &APPEARANCE,
    &NEW_DRAFT,
    &PROJECTS,
    &OPEN_PROJECT,
    &NEW_PROJECT,
    &PROJECT_SETTINGS,
    &OPEN_GITHUB,
    &GITHUB_ACTIONS,
    &EXPORT,
    &PUBLISH,
    &REVEAL,
    &FIND,
    &SIDEBAR,
    &GO_TO_SCENE,
    &GO_TO_FILE,
    &ALL_COMMANDS,
    &SOURCE_FILES,
    &ASK,
    &AI_CONNECTIONS,
    &REVIEWERS,
    &SHORTCUTS,
    &FIRST_STORY,
];

fn item<R: Runtime>(app: &AppHandle<R>, command: &Command) -> tauri::Result<MenuItem<R>> {
    MenuItem::with_id(app, command.id, command.label, true, command.shortcut)
}

fn submenu<R: Runtime>(
    app: &AppHandle<R>,
    title: &str,
    entries: &[Option<&Command>],
) -> tauri::Result<Submenu<R>> {
    let menu = Submenu::new(app, title, true)?;
    for entry in entries {
        match entry {
            Some(command) => menu.append(&item(app, command)?)?,
            None => menu.append(&PredefinedMenuItem::separator(app)?)?,
        }
    }
    Ok(menu)
}

/// Builds the whole menu bar: the standard Mac menus plus Studio's own actions.
pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        ..Default::default()
    };
    let sep = || PredefinedMenuItem::separator(app);

    let app_menu = Submenu::new(app, info.name.clone(), true)?;
    let updates = MenuItem::with_id(
        app,
        CHECK_FOR_UPDATES,
        "Check for Updates…",
        true,
        None::<&str>,
    )?;
    let app_items: Vec<Box<dyn IsMenuItem<R>>> = vec![
        Box::new(PredefinedMenuItem::about(app, None, Some(about))?),
        Box::new(updates),
        Box::new(sep()?),
        Box::new(item(app, &APPEARANCE)?),
        Box::new(sep()?),
        Box::new(PredefinedMenuItem::services(app, None)?),
        Box::new(sep()?),
        Box::new(PredefinedMenuItem::hide(app, None)?),
        Box::new(PredefinedMenuItem::hide_others(app, None)?),
        Box::new(PredefinedMenuItem::show_all(app, None)?),
        Box::new(sep()?),
        Box::new(PredefinedMenuItem::quit(app, None)?),
    ];
    for entry in &app_items {
        app_menu.append(entry.as_ref())?;
    }

    let file = submenu(
        app,
        "File",
        &[
            Some(&NEW_DRAFT),
            None,
            Some(&PROJECTS),
            Some(&OPEN_PROJECT),
            Some(&NEW_PROJECT),
            Some(&PROJECT_SETTINGS),
            None,
            Some(&OPEN_GITHUB),
            Some(&GITHUB_ACTIONS),
            None,
            Some(&EXPORT),
            Some(&PUBLISH),
            None,
            Some(&REVEAL),
            None,
        ],
    )?;
    file.append(&PredefinedMenuItem::close_window(app, None)?)?;

    let edit = Submenu::new(app, "Edit", true)?;
    edit.append(&PredefinedMenuItem::undo(app, None)?)?;
    edit.append(&PredefinedMenuItem::redo(app, None)?)?;
    edit.append(&sep()?)?;
    edit.append(&PredefinedMenuItem::cut(app, None)?)?;
    edit.append(&PredefinedMenuItem::copy(app, None)?)?;
    edit.append(&PredefinedMenuItem::paste(app, None)?)?;
    edit.append(&PredefinedMenuItem::select_all(app, None)?)?;
    edit.append(&sep()?)?;
    edit.append(&item(app, &FIND)?)?;

    let view = submenu(
        app,
        "View",
        &[
            Some(&SIDEBAR),
            None,
            Some(&GO_TO_SCENE),
            Some(&GO_TO_FILE),
            Some(&ALL_COMMANDS),
            None,
            Some(&SOURCE_FILES),
            None,
        ],
    )?;
    view.append(&PredefinedMenuItem::fullscreen(app, None)?)?;

    let ai = submenu(
        app,
        "AI",
        &[Some(&ASK), None, Some(&AI_CONNECTIONS), Some(&REVIEWERS)],
    )?;

    let window = Submenu::with_id(app, WINDOW_SUBMENU_ID, "Window", true)?;
    window.append(&PredefinedMenuItem::minimize(app, None)?)?;
    window.append(&PredefinedMenuItem::maximize(app, None)?)?;
    window.append(&sep()?)?;
    window.append(&PredefinedMenuItem::close_window(app, None)?)?;

    let help = Submenu::with_id(app, HELP_SUBMENU_ID, "Help", true)?;
    help.append(&item(app, &SHORTCUTS)?)?;
    help.append(&item(app, &FIRST_STORY)?)?;

    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &ai, &window, &help])
}

/// Sends a menu click to the window. Returns false for ids this module doesn't own.
pub fn handle<R: Runtime>(app: &AppHandle<R>, id: &str) -> bool {
    let known = id == CHECK_FOR_UPDATES || COMMANDS.iter().any(|command| command.id == id);
    if !known {
        return false;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
        let _ = if id == CHECK_FOR_UPDATES {
            window.emit(CHECK_FOR_UPDATES, ())
        } else {
            window.emit(MENU_EVENT, id)
        };
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn ids_labels_and_shortcuts_are_unique() {
        let mut ids = HashSet::new();
        let mut labels = HashSet::new();
        let mut shortcuts = HashSet::new();
        for command in COMMANDS {
            assert!(ids.insert(command.id), "duplicate id {}", command.id);
            assert!(
                labels.insert(command.label),
                "duplicate label {}",
                command.label
            );
            if let Some(shortcut) = command.shortcut {
                assert!(shortcuts.insert(shortcut), "duplicate shortcut {shortcut}");
                // Names muda's accelerator parser accepts for the keys used here.
                let keys = [
                    "CmdOrCtrl",
                    "Shift",
                    "Comma",
                    "Slash",
                    "Backslash",
                    "N",
                    "O",
                    "F",
                    "K",
                    "P",
                    "J",
                ];
                assert!(
                    shortcut.split('+').all(|part| keys.contains(&part)),
                    "unexpected key in {shortcut}"
                );
            }
        }
        assert!(!ids.contains(CHECK_FOR_UPDATES));
    }

    #[test]
    fn window_command_list_matches() {
        let source = include_str!("../../src/menuCommands.ts");
        for command in COMMANDS {
            assert!(
                source.contains(&format!("'{}'", command.id)),
                "window does not handle menu command {}",
                command.id
            );
        }
    }
}

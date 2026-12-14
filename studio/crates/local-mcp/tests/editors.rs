#![cfg(unix)]
use drafting_questions::review_workflow::{built_in_definitions, CustomReviewer};
use heinlein_local_mcp::{editors, LocalMcp, Selection};
use serde_json::{json, Value};
use std::fs;

struct Fixture {
    _temp: tempfile::TempDir,
    root: std::path::PathBuf,
    custom: std::path::PathBuf,
    server: LocalMcp,
    project: String,
    scene: String,
}

fn fixture(proposals: bool) -> Fixture {
    let t = tempfile::tempdir_in(std::env::temp_dir().canonicalize().unwrap()).unwrap();
    let root = t.path().join("repository");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("chosen.md"), "She ran—fast.\r\n").unwrap();
    let custom = t.path().join("custom-reviewers");
    fs::create_dir(&custom).unwrap();
    let store = t.path().join("proposals");
    let server = LocalMcp::open_selected(
        &root,
        Selection::Scenes(vec!["chosen.md".into()]),
        proposals.then_some(store.as_path()),
        "Swarm synthetic".into(),
    )
    .unwrap()
    .with_custom_editors(custom.clone());
    let project = server.execute("list_projects", json!({})).unwrap()["projects"][0]["projectId"]
        .as_str()
        .unwrap()
        .to_owned();
    let scene = server
        .execute("list_scenes", json!({"projectId":project}))
        .unwrap()["scenes"][0]["sceneId"]
        .as_str()
        .unwrap()
        .to_owned();
    Fixture {
        _temp: t,
        root,
        custom,
        server,
        project,
        scene,
    }
}

fn custom_json(id: &str, name: &str, output: &str) -> Value {
    json!({"id":id,"version":1,"displayName":name,"description":"Pacing","instructions":"Look at pacing.","output":output})
}

#[test]
fn built_in_editors_match_studio_reviewer_definitions() {
    let studio = built_in_definitions();
    let ours = editors::built_in();
    assert_eq!(studio.len(), ours.len());
    for (s, o) in studio.iter().zip(&ours) {
        assert_eq!(s.id, o.id);
        assert_eq!(s.display_name, o.name);
        assert_eq!(s.instructions, o.focus);
    }
}

#[test]
fn custom_editors_use_studio_wording_and_skip_invalid_files() {
    let f = fixture(false);
    for output in ["notes", "notes_and_edits"] {
        let id = format!("custom-{output}");
        let value = custom_json(&id, "Pacing", output);
        fs::write(f.custom.join(format!("{id}.json")), value.to_string()).unwrap();
        let studio: CustomReviewer = serde_json::from_value(value).unwrap();
        let ours = editors::custom(&f.custom)
            .into_iter()
            .find(|e| e.id == id)
            .unwrap();
        assert_eq!(studio.definition().instructions, ours.focus);
        assert_eq!(ours.notes_only, output == "notes");
    }
    fs::write(
        f.custom.join("bad.json"),
        custom_json("no-prefix", "Bad", "notes").to_string(),
    )
    .unwrap();
    fs::write(f.custom.join("junk.json"), "not json").unwrap();
    let mut extra = custom_json("custom-extra", "Extra", "notes");
    extra["unexpected"] = json!(true);
    fs::write(f.custom.join("extra.json"), extra.to_string()).unwrap();
    std::os::unix::fs::symlink(
        f.custom.join("custom-notes.json"),
        f.custom.join("link.json"),
    )
    .unwrap();
    let listed = f.server.execute("list_editors", json!({})).unwrap();
    let ids: Vec<_> = listed["editors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["editorId"].as_str().unwrap())
        .collect();
    assert_eq!(
        ids,
        [
            "mechanical",
            "contextual",
            "custom-notes",
            "custom-notes_and_edits"
        ]
    );
    assert_eq!(listed["editors"][2]["output"], "notes");
    assert_eq!(listed["editors"][2]["source"], "custom");
}

#[test]
fn swarm_returns_briefs_and_a_snapshot_that_propose_scene_accepts() {
    let f = fixture(true);
    fs::write(
        f.custom.join("p.json"),
        custom_json("custom-pace", "Pacing", "notes").to_string(),
    )
    .unwrap();
    let swarm = f
        .server
        .execute(
            "start_editor_swarm",
            json!({"projectId":f.project,"sceneId":f.scene}),
        )
        .unwrap();
    assert_eq!(swarm["scene"]["text"], "She ran—fast.\r\n");
    assert_eq!(swarm["accessMode"], "readAndPropose");
    assert_eq!(swarm["manuscriptChanged"], false);
    let briefs = swarm["editors"].as_array().unwrap();
    assert_eq!(briefs.len(), 3);
    for brief in briefs {
        let text = brief["brief"].as_str().unwrap();
        assert!(text.contains("em dashes are protected"));
        assert!(text.contains("\"findings\""));
    }
    assert!(briefs[2]["brief"].as_str().unwrap().contains("notes only"));
    assert!(swarm["orchestration"]
        .as_str()
        .unwrap()
        .contains("subagent"));
    // The swarm's snapshot is the latest read, so a merged proposal is accepted.
    let proposal = f
        .server
        .execute(
            "propose_scene",
            json!({"projectId":f.project,"sceneId":f.scene,"snapshotId":swarm["scene"]["snapshotId"],
                "baseHash":swarm["scene"]["baseHash"],"replacementText":"She ran—faster.\r\n"}),
        )
        .unwrap();
    assert_eq!(proposal["requiresAuthorReview"], true);
    assert_eq!(
        fs::read_to_string(f.root.join("chosen.md")).unwrap(),
        "She ran—fast.\r\n"
    );
}

#[test]
fn swarm_selects_editors_and_rejects_unknown_or_out_of_scope_requests() {
    let f = fixture(false);
    let one = f
        .server
        .execute(
            "start_editor_swarm",
            json!({"projectId":f.project,"sceneId":f.scene,"editorIds":["contextual"]}),
        )
        .unwrap();
    assert_eq!(one["editors"].as_array().unwrap().len(), 1);
    assert_eq!(one["editors"][0]["editorId"], "contextual");
    assert_eq!(one["accessMode"], "readOnly");
    let call = |args: Value| f.server.execute("start_editor_swarm", args).unwrap_err().0;
    assert_eq!(
        call(json!({"projectId":f.project,"sceneId":f.scene,"editorIds":["nope"]})),
        "unknownEditor"
    );
    assert_eq!(
        call(json!({"projectId":f.project,"sceneId":f.scene,"editorIds":[]})),
        "invalidArguments"
    );
    assert_eq!(
        call(
            json!({"projectId":f.project,"sceneId":f.scene,"editorIds":["mechanical","mechanical"]})
        ),
        "invalidArguments"
    );
    assert_eq!(
        call(json!({"projectId":f.project,"sceneId":"0".repeat(64)})),
        "outOfScope"
    );
    assert_eq!(
        call(json!({"projectId":f.project,"sceneId":f.scene,"path":"/etc/passwd"})),
        "invalidArguments"
    );
}

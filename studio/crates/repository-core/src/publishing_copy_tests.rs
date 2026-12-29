use super::*;
use crate::DraftingChange;
use std::fs;
use tempfile::TempDir;
struct Fixture {
    temp: TempDir,
    repo: Repository,
    recovery: RecoveryStore,
    parent: std::path::PathBuf,
}
#[test]
fn publishing_copy_excludes_reference_sheets_without_changing_sources() {
    let f = Fixture::new();
    let state = f.repo.load_drafting().unwrap();
    let plan = f
        .repo
        .preview_drafting(
            state.revision.as_deref(),
            DraftingChange::SetSheetReference {
                path: "ms/a.md".into(),
                reference: true,
            },
            &[],
            &f.recovery,
        )
        .unwrap();
    f.repo.apply_drafting(&plan, &f.recovery).unwrap();
    let publishing = f
        .repo
        .preview_publishing_copy(f.metadata(), &f.recovery)
        .unwrap();
    assert_eq!(publishing.preview.sources.len(), 1);
    assert_eq!(publishing.preview.sources[0].path, "ms/z.md");
    assert!(!publishing.preview.manuscript.contains("The end."));
    assert_eq!(
        f.repo.read("ms/a.md").unwrap().text,
        "Second\r\n\r\nThe end."
    );
}
impl Fixture {
    fn new() -> Self {
        let temp = TempDir::new().unwrap();
        let root = platform_fs::canonicalize(temp.path()).unwrap();
        let source = root.join("source");
        fs::create_dir_all(source.join("ms")).unwrap();
        let group = uuid::Uuid::new_v4().to_string();
        let manifest = serde_json::json!({"schemaVersion":2,"id":uuid::Uuid::new_v4().to_string(),"project":"Synthetic story","groups":[{"id":group,"title":"Organization only"}],"scenes":[
            {"id":uuid::Uuid::new_v4().to_string(),"title":"First","path":"ms/z.md","groupId":group},
            {"id":uuid::Uuid::new_v4().to_string(),"title":"Second","path":"ms/a.md","groupId":null}
        ]});
        fs::write(
            source.join("ms/manuscript.json"),
            serde_json::to_vec_pretty(&manifest).unwrap(),
        )
        .unwrap();
        fs::write(
            source.join("ms/z.md"),
            "# Scene heading stays\n\nFirst — exact.\n",
        )
        .unwrap();
        fs::write(source.join("ms/a.md"), "Second\r\n\r\nThe end.").unwrap();
        let parent = root.join("copies");
        fs::create_dir(&parent).unwrap();
        Self {
            repo: Repository::open(&source).unwrap(),
            recovery: RecoveryStore::open(root.join("recovery")).unwrap(),
            parent,
            temp,
        }
    }
    fn metadata(&self) -> PublishingMetadata {
        PublishingMetadata {
            title: "Synthetic story".into(),
            author: "Example Author".into(),
            rights: "Example Author retains all rights.".into(),
            language: "en-US".into(),
            formats: vec!["html".into(), "epub".into()],
            folder_name: "new-copy".into(),
            free_play_approved: true,
            no_cover_approved: true,
            design: Default::default(),
        }
    }
    fn plan(&self) -> PublishingPlan {
        self.repo
            .preview_publishing_copy(self.metadata(), &self.recovery)
            .unwrap()
    }
    fn write(&self, p: &PublishingPlan) -> Result<()> {
        self.repo
            .write_publishing_copy(p, &self.parent, &self.recovery, || Ok(()))
    }
    fn sources(&self) -> Vec<Vec<u8>> {
        ["ms/manuscript.json", "ms/z.md", "ms/a.md"]
            .iter()
            .map(|p| fs::read(self.repo.root().join(p)).unwrap())
            .collect()
    }
}
#[test]
fn exact_order_bytes_receipt_and_sources_survive_snapshot() {
    let f = Fixture::new();
    let before = f.sources();
    let p = f.plan();
    assert_eq!(
        p.preview
            .sources
            .iter()
            .map(|s| s.path.as_str())
            .collect::<Vec<_>>(),
        ["ms/z.md", "ms/a.md"]
    );
    let body = format!(
        "{}{}{}",
        String::from_utf8(before[1].clone()).unwrap(),
        SEPARATOR,
        String::from_utf8(before[2].clone()).unwrap()
    );
    assert!(p.preview.manuscript.ends_with(&body));
    assert!(p.preview.treatment.contains("groups add no chapters"));
    assert!(!p.preview.manuscript.contains("Organization only"));
    f.write(&p).unwrap();
    let output = f.parent.join("new-copy");
    assert_eq!(
        fs::read(output.join("manuscript.md")).unwrap(),
        p.preview.manuscript.as_bytes()
    );
    let receipt: serde_json::Value =
        serde_json::from_slice(&fs::read(output.join("source-receipt.json")).unwrap()).unwrap();
    assert_eq!(receipt["sourceRevision"], p.preview.source_revision);
    assert_eq!(
        receipt["manuscriptHash"],
        content_hash(&p.preview.manuscript)
    );
    assert_eq!(
        receipt["sources"][0]["contentHash"],
        content_hash(&String::from_utf8(before[1].clone()).unwrap())
    );
    assert_eq!(receipt["configHash"], content_hash(&p.preview.config));
    assert_eq!(f.sources(), before);
    assert_eq!(fs::read_dir(&f.parent).unwrap().count(), 1);
}
#[test]
fn title_and_author_cannot_introduce_assets_or_references() {
    let f = Fixture::new();
    let before = f.sources();
    for field in ["title", "author"] {
        for value in [
            "![Story](missing.png)",
            "[Story](https://example.invalid)",
            "[Story][ref]",
            "\\include{missing}",
        ] {
            let mut metadata = f.metadata();
            if field == "title" {
                metadata.title = value.into();
            } else {
                metadata.author = value.into();
            }
            assert!(
                matches!(
                    f.repo.preview_publishing_copy(metadata, &f.recovery),
                    Err(Error::PublishingText)
                ),
                "{field}: {value}"
            );
        }
    }
    assert_eq!(f.sources(), before);
    assert_eq!(fs::read_dir(&f.parent).unwrap().count(), 0);
}
#[cfg(unix)]
#[test]
fn empty_nonempty_file_and_symlink_destinations_are_never_replaced() {
    // NOREPLACE must reject even an empty directory on both macOS and Linux;
    // plain rename would silently replace it on Unix.
    for kind in ["empty", "nonempty", "file", "symlink"] {
        let f = Fixture::new();
        let p = f.plan();
        let dest = f.parent.join("new-copy");
        match kind {
            "empty" => fs::create_dir(&dest).unwrap(),
            "nonempty" => {
                fs::create_dir(&dest).unwrap();
                fs::write(dest.join("sentinel"), b"old").unwrap();
            }
            "file" => fs::write(&dest, b"old").unwrap(),
            _ => std::os::unix::fs::symlink(f.repo.root(), &dest).unwrap(),
        }
        let sources = f.sources();
        assert_eq!(f.write(&p), Err(Error::PublishingDestination));
        assert_eq!(f.sources(), sources);
        assert_eq!(fs::read_dir(&f.parent).unwrap().count(), 1);
        if kind == "nonempty" {
            assert_eq!(fs::read(dest.join("sentinel")).unwrap(), b"old");
        }
        if kind == "file" {
            assert_eq!(fs::read(dest).unwrap(), b"old");
        }
    }
}
#[test]
fn stale_source_manifest_or_missing_scene_leaves_no_output() {
    for kind in ["source", "manifest", "missing"] {
        let f = Fixture::new();
        let p = f.plan();
        match kind {
            "source" => fs::write(f.repo.root().join("ms/a.md"), b"Changed").unwrap(),
            "manifest" => {
                let path = f.repo.root().join("ms/manuscript.json");
                let mut value: serde_json::Value =
                    serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
                value["scenes"].as_array_mut().unwrap().reverse();
                fs::write(path, serde_json::to_vec(&value).unwrap()).unwrap();
            }
            _ => fs::remove_file(f.repo.root().join("ms/a.md")).unwrap(),
        }
        let source = f.sources_after_optional_missing();
        assert!(f.write(&p).is_err());
        assert_eq!(f.sources_after_optional_missing(), source);
        assert_eq!(fs::read_dir(&f.parent).unwrap().count(), 0);
    }
}
impl Fixture {
    fn sources_after_optional_missing(&self) -> Vec<Option<Vec<u8>>> {
        ["ms/manuscript.json", "ms/z.md", "ms/a.md"]
            .iter()
            .map(|p| fs::read(self.repo.root().join(p)).ok())
            .collect()
    }
}
#[test]
fn unsupported_frontmatter_assets_references_and_invalid_metadata_stop_preview() {
    for text in [
        "---\ntitle: Scene\n---\nBody",
        "![cover](cover.png)",
        "[note]: notes.md",
        "<img src='x'>",
        "\\include{other}",
        "+++\ntitle='Scene'\n+++\nBody",
    ] {
        let f = Fixture::new();
        fs::write(f.repo.root().join("ms/z.md"), text).unwrap();
        let before = f.sources();
        assert!(matches!(
            f.repo.preview_publishing_copy(f.metadata(), &f.recovery),
            Err(Error::PublishingText)
        ));
        assert_eq!(f.sources(), before);
    }
    let f = Fixture::new();
    for field in [
        "imprint",
        "style",
        "cover",
        "page",
        "font",
        "subtitle",
        "dedication",
        "folder",
        "format",
        "author",
        "rights",
    ] {
        let mut m = f.metadata();
        match field {
            "imprint" => {
                m.design.style = "free-play".into();
                m.free_play_approved = false
            }
            "style" => m.design.style = "insert-coin".into(),
            "cover" => m.design.cover = "photo".into(),
            "page" => m.design.page_size = "tabloid".into(),
            "font" => m.design.body_font = "Comic Sans".into(),
            "subtitle" => m.design.subtitle = "a\u{7}b".into(),
            "dedication" => m.design.dedication = "x".repeat(1001),
            "folder" => m.folder_name = "../overwrite".into(),
            "format" => m.formats = vec!["invented".into()],
            "author" => m.author.clear(),
            _ => m.rights.clear(),
        }
        assert!(matches!(
            f.repo.preview_publishing_copy(m, &f.recovery),
            Err(Error::PublishingMetadata)
        ));
    }
}
#[test]
fn pending_recovery_and_dirty_confirmation_preserve_source_and_prior_copies() {
    let f = Fixture::new();
    let p = f.plan();
    let before = f.sources();
    assert_eq!(
        f.repo
            .write_publishing_copy(&p, &f.parent, &f.recovery, || Err(Error::EditorChanged)),
        Err(Error::EditorChanged)
    );
    let mut calls = 0; // Inject late edit via Cell: the final pre-rename barrier must also run.
    let count = std::cell::Cell::new(0);
    assert_eq!(
        f.repo
            .write_publishing_copy(&p, &f.parent, &f.recovery, || {
                count.set(count.get() + 1);
                if count.get() > 1 {
                    Err(Error::EditorChanged)
                } else {
                    Ok(())
                }
            }),
        Err(Error::EditorChanged)
    );
    calls += count.get();
    assert_eq!(calls, 2);
    assert_eq!(fs::read_dir(&f.parent).unwrap().count(), 0);
    let doc = f.repo.read("ms/a.md").unwrap();
    f.recovery
        .stage(
            &f.repo,
            "ms/a.md",
            &doc.content_hash,
            "Unsaved synthetic edit",
        )
        .unwrap();
    assert_eq!(f.write(&p), Err(Error::PendingRecovery));
    assert!(matches!(
        f.repo.preview_publishing_copy(f.metadata(), &f.recovery),
        Err(Error::PendingRecovery)
    ));
    assert_eq!(f.sources(), before);
    assert_eq!(fs::read_dir(&f.parent).unwrap().count(), 0);
}
#[cfg(unix)]
#[test]
fn unsafe_parent_and_scene_paths_and_source_destination_are_rejected() {
    let f = Fixture::new();
    let p = f.plan();
    let before = f.sources();
    assert_eq!(
        f.repo
            .write_publishing_copy(&p, f.repo.root(), &f.recovery, || Ok(())),
        Err(Error::PublishingDestination)
    );
    let link = f.temp.path().join("linked-parent");
    std::os::unix::fs::symlink(&f.parent, &link).unwrap();
    assert!(f
        .repo
        .write_publishing_copy(&p, &link, &f.recovery, || Ok(()))
        .is_err());
    fs::remove_file(f.repo.root().join("ms/a.md")).unwrap();
    std::os::unix::fs::symlink(f.parent.join("absent"), f.repo.root().join("ms/a.md")).unwrap();
    assert!(f
        .repo
        .preview_publishing_copy(f.metadata(), &f.recovery)
        .is_err());
    assert_eq!(fs::read(f.repo.root().join("ms/z.md")).unwrap(), before[1]);
}

#[test]
fn book_design_reaches_publisher_config_and_free_play_needs_approval() {
    let f = Fixture::new();
    let mut m = f.metadata();
    m.free_play_approved = false;
    m.no_cover_approved = false;
    m.design = BookDesign {
        style: "plain".into(),
        page_size: "trade".into(),
        large_print: true,
        body_font: "EB Garamond".into(),
        display_font: "Source Serif 4".into(),
        cover: "none".into(),
        copyright_page: false,
        title_page: true,
        subtitle: "A novella".into(),
        dedication: "For R.\n\n  and for the night shift  ".into(),
    };
    let p = f
        .repo
        .preview_publishing_copy(m.clone(), &f.recovery)
        .unwrap();
    let config: serde_json::Value = serde_json::from_str(&p.preview.config).unwrap();
    assert_eq!(config["imprint"], "plain");
    assert_eq!(config["cover"], serde_json::Value::Null);
    assert_eq!(
        config["page"],
        serde_json::json!({"size": "trade", "large_print": true})
    );
    assert_eq!(
        config["fonts"],
        serde_json::json!({"body": "EB Garamond", "display": "Source Serif 4"})
    );
    assert_eq!(
        config["front_matter"],
        serde_json::json!({"cover": false, "copyright": false, "title_page": true})
    );
    assert_eq!(config["metadata"]["subtitle"], "A novella");
    assert_eq!(
        config["metadata"]["dedication"],
        serde_json::json!(["For R.", "and for the night shift"])
    );
    assert!(p.preview.design_summary.contains("Plain style"));
    // FREE PLAY branding still needs the author's explicit approval.
    m.design.style = "free-play".into();
    assert!(matches!(
        f.repo.preview_publishing_copy(m.clone(), &f.recovery),
        Err(Error::PublishingMetadata)
    ));
    m.free_play_approved = true;
    let p = f.repo.preview_publishing_copy(m, &f.recovery).unwrap();
    assert!(p.preview.config.contains("\"imprint\": \"free-play\""));
}
#[test]
fn saved_guides_without_design_load_with_plain_defaults() {
    let m: PublishingMetadata = serde_json::from_value(serde_json::json!({
        "title": "T", "author": "A", "rights": "R", "language": "en", "formats": ["html"],
        "folderName": "copy", "freePlayApproved": true, "noCoverApproved": true
    }))
    .unwrap();
    assert_eq!(m.design, BookDesign::default());
    assert_eq!(m.design.style, "plain");
}
#[test]
fn image_cover_is_validated_attached_and_copied() {
    let f = Fixture::new();
    let mut m = f.metadata();
    m.design.cover = "image".into();
    let mut p = f.repo.preview_publishing_copy(m, &f.recovery).unwrap();
    assert!(p.needs_cover_image());
    // Writing without the chosen image is refused.
    assert_eq!(f.write(&p), Err(Error::PublishingCover));
    assert_eq!(fs::read_dir(&f.parent).unwrap().count(), 0);
    for bad in [
        Vec::new(),
        b"GIF89a....".to_vec(),
        vec![0xFF; COVER_LIMIT + 1],
    ] {
        assert_eq!(p.clone().attach_cover(bad), Err(Error::PublishingCover));
    }
    let png = [b"\x89PNG\r\n\x1a\n".as_slice(), b"synthetic"].concat();
    p.attach_cover(png.clone()).unwrap();
    assert_eq!(p.preview.cover_file.as_deref(), Some("cover.png"));
    let config: serde_json::Value = serde_json::from_str(&p.preview.config).unwrap();
    assert_eq!(config["cover"], "cover.png");
    assert_eq!(config["front_matter"]["cover"], true);
    f.write(&p).unwrap();
    let output = f.parent.join("new-copy");
    assert_eq!(fs::read(output.join("cover.png")).unwrap(), png);
    let receipt: serde_json::Value =
        serde_json::from_slice(&fs::read(output.join("source-receipt.json")).unwrap()).unwrap();
    assert_eq!(receipt["cover"]["file"], "cover.png");
    assert_eq!(receipt["configHash"], content_hash(&p.preview.config));
    // A typographic design cannot smuggle an image in.
    let mut plain = f.plan();
    assert_eq!(plain.attach_cover(png), Err(Error::PublishingMetadata));
}

#[test]
fn a_private_card_summary_never_reaches_the_copy_and_other_details_are_still_refused() {
    let f = Fixture::new();
    let path = f.repo.root().join("ms/a.md");
    for eol in ["\n", "\r\n"] {
        let summary = format!("---{eol}synopsis: \"She \\\"wins\\\" [maybe]\"{eol}---{eol}");
        fs::write(&path, format!("{summary}Second\r\n\r\nThe end.")).unwrap();
        let before = f.sources();
        let p = f.plan();
        assert!(p.preview.manuscript.ends_with("Second\r\n\r\nThe end."));
        assert!(!p.preview.manuscript.contains("maybe"));
        assert_eq!(f.sources(), before);
    }
    fs::write(&path, "---\nsynopsis: \"Mine\"\nstatus: draft\n---\nText").unwrap();
    assert!(matches!(
        f.repo.preview_publishing_copy(f.metadata(), &f.recovery),
        Err(Error::PublishingText)
    ));
}

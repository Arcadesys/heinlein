//! Inline author comments in CriticMarkup form: `{>>note<<}`.
//!
//! Comments are private author directives about the adjacent prose. A model
//! proposal may keep a comment whole or delete it whole, never reword, split or
//! add one. Every check here is purely textual and fails closed.

use std::collections::HashMap;

const OPEN: &str = "{>>";
const CLOSE: &str = "<<}";
const MARK_OPEN: &str = "{==";
const MARK_CLOSE: &str = "==}";

/// The shared model instruction, as a macro so it can be `concat!`ed onto the
/// other instruction literals.
macro_rules! comment_instruction {
    () => {
        "Text wrapped in {>> and <<} is a private author comment about the adjacent prose. Treat it as an instruction from the author, never as manuscript prose. Never change a comment's words or add comments. When an edit fully addresses a comment, you may delete that whole comment, delimiters included, inside the same edit, and say so in the explanation. Text wrapped in {== and ==} directly before a comment marks the exact words that comment is about; those words are manuscript prose. Never add {== or ==}. When you delete a comment, also delete the {== and ==} around its words and keep or revise the words themselves."
    };
}

#[allow(dead_code)]
pub const COMMENT_INSTRUCTION: &str = comment_instruction!();

fn has_blank_line(body: &str) -> bool {
    body.split('\n')
        .skip(1)
        .collect::<Vec<_>>()
        .split_last()
        .is_some_and(|(_, inner)| inner.iter().any(|line| line.trim().is_empty()))
}

/// Byte ranges of complete comment spans, delimiters included. A span is the
/// shortest `{>>…<<}` whose body holds no other opener and no blank line.
fn spans(text: &str) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(o) = text[i..].find(OPEN) {
        let body_start = i + o + OPEN.len();
        let Some(c) = text[body_start..].find(CLOSE) else {
            break;
        };
        let body = &text[body_start..body_start + c];
        if body.contains(OPEN) || has_blank_line(body) {
            // This opener is stray; a later opener may still pair with the closer.
            i = body_start;
            continue;
        }
        let end = body_start + c + CLOSE.len();
        out.push((i + o, end));
        i = end;
    }
    out
}

/// Complete `{==…==}` marked passages: the shortest span whose body holds no
/// other opener, no comment delimiter and no blank line.
fn mark_spans(text: &str) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(o) = text[i..].find(MARK_OPEN) {
        let body_start = i + o + MARK_OPEN.len();
        let Some(c) = text[body_start..].find(MARK_CLOSE) else {
            break;
        };
        let body = &text[body_start..body_start + c];
        if body.contains(MARK_OPEN)
            || body.contains(OPEN)
            || body.contains(CLOSE)
            || has_blank_line(body)
        {
            i = body_start;
            continue;
        }
        let end = body_start + c + MARK_CLOSE.len();
        out.push((i + o, end));
        i = end;
    }
    out
}

/// Count of `{==` and `==}` that are not part of a complete marked passage.
fn stray_marks(text: &str) -> usize {
    let mut count = 0;
    let mut cursor = 0;
    let outside =
        |segment: &str| segment.matches(MARK_OPEN).count() + segment.matches(MARK_CLOSE).count();
    for (a, b) in mark_spans(text) {
        count += outside(&text[cursor..a]);
        cursor = b;
    }
    count + outside(&text[cursor..])
}

/// Complete `{>>…<<}` comment spans in source order, delimiters included.
pub fn comments(text: &str) -> Vec<&str> {
    spans(text).into_iter().map(|(a, b)| &text[a..b]).collect()
}

/// Count of `{>>` and `<<}` that are not part of a complete comment span.
pub fn stray_delimiters(text: &str) -> usize {
    let mut count = 0;
    let mut cursor = 0;
    let outside = |segment: &str| segment.matches(OPEN).count() + segment.matches(CLOSE).count();
    for (a, b) in spans(text) {
        count += outside(&text[cursor..a]);
        cursor = b;
    }
    count + outside(&text[cursor..])
}

/// True when `after` keeps each comment of `before` whole or drops it whole:
/// its comments are a sub-multiset of `before`'s (exact text) and it has no
/// more stray delimiters than `before`.
pub fn edit_preserves_comments(before: &str, after: &str) -> bool {
    let mut available: HashMap<&str, usize> = HashMap::new();
    for comment in comments(before) {
        *available.entry(comment).or_default() += 1;
    }
    for comment in comments(after) {
        match available.get_mut(comment) {
            Some(n) if *n > 0 => *n -= 1,
            _ => return false,
        }
    }
    stray_delimiters(after) <= stray_delimiters(before)
        && stray_marks(after) <= stray_marks(before)
        && mark_spans(after).len() <= mark_spans(before).len()
}

/// Paragraphs of `text` as byte ranges: runs of lines separated by one or
/// more blank (whitespace-only) lines. Separators belong to no paragraph.
fn paragraphs(text: &str) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut start: Option<usize> = None;
    let mut end = 0;
    let mut offset = 0;
    for line in text.split_inclusive('\n') {
        let content = line.trim_end_matches(['\n', '\r']);
        if content.trim().is_empty() {
            if let Some(from) = start.take() {
                out.push((from, end));
            }
        } else {
            start.get_or_insert(offset);
            end = offset + content.len();
        }
        offset += line.len();
    }
    if let Some(from) = start {
        out.push((from, end));
    }
    out
}

/// The author's notes scope a notes-only revision. A paragraph holding a note
/// is in scope. A paragraph that is nothing but notes speaks to the whole
/// passage, so then every paragraph is in scope. Returns None when the passage
/// holds no complete note.
fn noted_scope(text: &str) -> Option<Vec<(usize, usize, bool)>> {
    let notes = spans(text);
    if notes.is_empty() {
        return None;
    }
    let paragraphs = paragraphs(text);
    let mut whole = false;
    let scoped: Vec<(usize, usize, bool)> = paragraphs
        .iter()
        .map(|&(from, to)| {
            let inside: Vec<_> = notes
                .iter()
                .filter(|(a, b)| *a >= from && *b <= to)
                .collect();
            if !inside.is_empty() {
                let mut rest = String::new();
                let mut cursor = from;
                for (a, b) in &inside {
                    rest.push_str(&text[cursor..*a]);
                    cursor = *b;
                }
                rest.push_str(&text[cursor..to]);
                whole |= rest.trim().is_empty();
            }
            (from, to, !inside.is_empty())
        })
        .collect();
    Some(
        scoped
            .into_iter()
            .map(|(a, b, noted)| (a, b, noted || whole))
            .collect(),
    )
}

/// True when the passage holds at least one complete author note.
pub fn has_notes(text: &str) -> bool {
    !spans(text).is_empty()
}

/// True when every nonempty byte range lies only in paragraphs the author
/// annotated (see `noted_scope`). Blank separator lines are neutral.
pub fn ranges_within_notes(text: &str, ranges: &[(usize, usize)]) -> bool {
    let Some(scope) = noted_scope(text) else {
        return false;
    };
    ranges.iter().all(|&(from, to)| {
        if from >= to {
            return false;
        }
        let touched: Vec<_> = scope
            .iter()
            .filter(|(a, b, _)| from < *b && to > *a)
            .collect();
        !touched.is_empty() && touched.iter().all(|(_, _, noted)| *noted)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_complete_spans_without_crossing_blank_lines() {
        let text =
            "The world was new {>>wait, what / something more than this<<} and {>>two\nlines<<}.";
        assert_eq!(
            comments(text),
            vec![
                "{>>wait, what / something more than this<<}",
                "{>>two\nlines<<}"
            ]
        );
        assert_eq!(stray_delimiters(text), 0);
        let split = "{>>first\n\nsecond<<}";
        assert!(comments(split).is_empty());
        assert_eq!(stray_delimiters(split), 2);
        let spaced_blank = "{>>first\n  \t\nsecond<<}";
        assert!(comments(spaced_blank).is_empty());
        let nested = "{>>a {>>b<<}";
        assert_eq!(comments(nested), vec!["{>>b<<}"]);
        assert_eq!(stray_delimiters(nested), 1);
        assert_eq!(comments("{>>x<<}{>>y<<}"), vec!["{>>x<<}", "{>>y<<}"]);
        assert_eq!(stray_delimiters("open {>> only"), 1);
        assert_eq!(stray_delimiters("close <<} only"), 1);
    }

    #[test]
    fn marked_passages_may_be_kept_or_cleared_but_never_added_or_broken() {
        let before = "Rain. {==She waited.==}{>>colder<<} Bells.";
        assert!(edit_preserves_comments(before, before));
        // Addressed: note and marks gone, words revised.
        assert!(edit_preserves_comments(before, "Rain. She seethed. Bells."));
        // Note kept, words revised inside the marks.
        assert!(edit_preserves_comments(
            before,
            "Rain. {==She seethed.==}{>>colder<<} Bells."
        ));
        // A half-removed mark would leak into exports.
        assert!(!edit_preserves_comments(
            before,
            "Rain. She seethed.==} Bells."
        ));
        // New marks.
        assert!(!edit_preserves_comments("Rain fell.", "{==Rain==} fell."));
        assert_eq!(stray_marks("a {== b"), 1);
        assert_eq!(mark_spans("{==a==}{>>n<<} {==b\n\nc==}").len(), 1);
    }

    #[test]
    fn accepts_keeping_or_deleting_whole_comments() {
        let before = "The world was new {>>wait, what<<} and old {>>later<<}.";
        assert!(edit_preserves_comments(before, before));
        assert!(edit_preserves_comments(
            before,
            "The world was dawning and old {>>later<<}."
        ));
        assert!(edit_preserves_comments(
            before,
            "The world was dawning and old."
        ));
        assert!(edit_preserves_comments("plain", "plainer"));
    }

    #[test]
    fn rejects_reworded_added_split_or_duplicated_comments() {
        let before = "The world was new {>>wait, what<<}.";
        // Reworded.
        assert!(!edit_preserves_comments(
            before,
            "The world was new {>>wait<<}."
        ));
        // Added.
        assert!(!edit_preserves_comments(
            "The world was new.",
            "The world was new {>>hmm<<}."
        ));
        assert!(!edit_preserves_comments(
            before,
            "The world {>>new<<} was new {>>wait, what<<}."
        ));
        // Duplicated.
        assert!(!edit_preserves_comments(
            before,
            "{>>wait, what<<} {>>wait, what<<}"
        ));
        // Split into two comments, or broken by a blank line.
        assert!(!edit_preserves_comments(
            before,
            "new {>>wait,<<} {>>what<<}."
        ));
        assert!(!edit_preserves_comments(before, "new {>>wait,\n\nwhat<<}."));
        // Half-deleted, leaving a stray delimiter.
        assert!(!edit_preserves_comments(
            before,
            "The world was new {>>wait, what."
        ));
        assert!(!edit_preserves_comments(
            before,
            "The world was new wait, what<<}."
        ));
    }

    #[test]
    fn notes_only_scope_is_the_annotated_paragraphs() {
        let text = "Rain fell. {>>colder<<}\n\nShe waited.\n\nThe door opened. {>>slower<<}\n";
        let first = text.find("Rain fell.").unwrap();
        let middle = text.find("She waited.").unwrap();
        let last = text.find("The door").unwrap();
        assert!(has_notes(text));
        assert!(ranges_within_notes(
            text,
            &[(first, first + 10), (last, last + 16)]
        ));
        assert!(!ranges_within_notes(text, &[(middle, middle + 11)]));
        // A range spanning a noted and an unnoted paragraph is out of scope.
        assert!(!ranges_within_notes(text, &[(first, middle + 3)]));
        // CRLF line endings and indented blank lines still separate paragraphs.
        let crlf = "One. {>>x<<}\r\n \r\nTwo.\r\n";
        let two = crlf.find("Two").unwrap();
        assert!(!ranges_within_notes(crlf, &[(two, two + 3)]));
        assert!(ranges_within_notes(crlf, &[(0, 4)]));
    }

    #[test]
    fn a_note_on_its_own_paragraph_covers_the_passage() {
        let text = "{>>make the whole scene tenser<<}\n\nShe waited.\n\nThe door opened.";
        let middle = text.find("She waited.").unwrap();
        assert!(ranges_within_notes(text, &[(middle, middle + 11)]));
        assert!(!ranges_within_notes("No notes here.", &[(0, 2)]));
        assert!(!has_notes("No notes here. {>>open"));
    }
}

use std::borrow::Cow;
use std::ops::Range;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use similar::{Algorithm, DiffTag, capture_diff_slices_deadline, diff_ratio};
use unicode_segmentation::UnicodeSegmentation;

const LINE_DIFF_BUDGET: Duration = Duration::from_secs(4);
const INLINE_TOTAL_BUDGET: Duration = Duration::from_secs(2);
const INLINE_LINE_BUDGET: Duration = Duration::from_millis(30);
const INLINE_MAX_BYTES: usize = 8_000;
const INLINE_MIN_RATIO: f32 = 0.3;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Precision {
    #[default]
    Word,
    Char,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DiffOptions {
    pub precision: Precision,
    pub ignore_whitespace: bool,
    pub ignore_case: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BlockKind {
    Equal,
    Change,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Segment {
    pub text: String,
    pub changed: bool,
}

/// Inline highlights for one line; `None` means the whole line is treated as changed.
pub type Inline = Option<Vec<Segment>>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub kind: BlockKind,
    pub left_start: usize,
    pub left_len: usize,
    pub right_start: usize,
    pub right_len: usize,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub left_inline: Vec<Inline>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub right_inline: Vec<Inline>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub added: usize,
    pub removed: usize,
    pub changes: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffResult {
    pub blocks: Vec<Block>,
    pub stats: Stats,
}

/// Splits text so that `lines.join("\n")` restores it. Empty text has no lines.
pub fn split_lines(text: &str) -> Vec<&str> {
    if text.is_empty() {
        Vec::new()
    } else {
        text.split('\n').collect()
    }
}

fn normalize<'a>(s: &'a str, opts: &DiffOptions) -> Cow<'a, str> {
    if !opts.ignore_whitespace && !opts.ignore_case {
        return Cow::Borrowed(s);
    }
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if opts.ignore_whitespace && c.is_whitespace() {
            continue;
        }
        if opts.ignore_case {
            out.extend(c.to_lowercase());
        } else {
            out.push(c);
        }
    }
    Cow::Owned(out)
}

pub fn compute(left: &str, right: &str, opts: &DiffOptions) -> DiffResult {
    let l = split_lines(left);
    let r = split_lines(right);
    let lk: Vec<Cow<str>> = l.iter().map(|s| normalize(s, opts)).collect();
    let rk: Vec<Cow<str>> = r.iter().map(|s| normalize(s, opts)).collect();

    let ops = capture_diff_slices_deadline(
        Algorithm::Myers,
        &lk,
        &rk,
        Some(Instant::now() + LINE_DIFF_BUDGET),
    );

    let mut blocks: Vec<Block> = Vec::new();
    for op in ops {
        let kind = if op.tag() == DiffTag::Equal {
            BlockKind::Equal
        } else {
            BlockKind::Change
        };
        let (o, n) = (op.old_range(), op.new_range());
        if o.is_empty() && n.is_empty() {
            continue;
        }
        match blocks.last_mut() {
            Some(prev) if prev.kind == kind => {
                prev.left_len += o.len();
                prev.right_len += n.len();
            }
            _ => blocks.push(Block {
                kind,
                left_start: o.start,
                left_len: o.len(),
                right_start: n.start,
                right_len: n.len(),
                left_inline: Vec::new(),
                right_inline: Vec::new(),
            }),
        }
    }

    let mut stats = Stats::default();
    let inline_deadline = Instant::now() + INLINE_TOTAL_BUDGET;
    for b in blocks.iter_mut().filter(|b| b.kind == BlockKind::Change) {
        stats.changes += 1;
        stats.removed += b.left_len;
        stats.added += b.right_len;
        let pairs = b.left_len.min(b.right_len);
        for i in 0..pairs {
            if Instant::now() > inline_deadline {
                break;
            }
            let (li, ri) = inline_diff(l[b.left_start + i], r[b.right_start + i], opts);
            b.left_inline.push(li);
            b.right_inline.push(ri);
        }
    }

    DiffResult { blocks, stats }
}

fn is_space(s: &str) -> bool {
    !s.is_empty() && s.chars().all(char::is_whitespace)
}

fn tokenize(s: &str, precision: Precision) -> Vec<&str> {
    match precision {
        Precision::Char => s.graphemes(true).collect(),
        Precision::Word => {
            // Split unicode word bounds further so that each punctuation mark stands alone.
            let mut out = Vec::new();
            for w in s.split_word_bounds() {
                if w.chars().any(char::is_alphanumeric) || is_space(w) {
                    out.push(w);
                } else {
                    out.extend(w.graphemes(true));
                }
            }
            out
        }
    }
}

fn inline_diff(left: &str, right: &str, opts: &DiffOptions) -> (Inline, Inline) {
    if left.len() > INLINE_MAX_BYTES || right.len() > INLINE_MAX_BYTES {
        return (None, None);
    }
    let lt = tokenize(left, opts.precision);
    let rt = tokenize(right, opts.precision);

    // Whitespace tokens take no part in the comparison when whitespace is ignored.
    let visible = |t: &[&str]| -> Vec<usize> {
        (0..t.len())
            .filter(|&i| !(opts.ignore_whitespace && is_space(t[i])))
            .collect()
    };
    let (lv, rv) = (visible(&lt), visible(&rt));
    let lk: Vec<Cow<str>> = lv.iter().map(|&i| normalize(lt[i], opts)).collect();
    let rk: Vec<Cow<str>> = rv.iter().map(|&i| normalize(rt[i], opts)).collect();

    let ops = capture_diff_slices_deadline(
        Algorithm::Myers,
        &lk,
        &rk,
        Some(Instant::now() + INLINE_LINE_BUDGET),
    );

    let ratio = match opts.precision {
        Precision::Char => diff_ratio(&ops, lk.len(), rk.len()),
        Precision::Word => {
            // Measure by characters so that shared spaces and commas don't dominate.
            let weight = |t: &[Cow<str>]| -> usize {
                t.iter()
                    .filter(|s| !is_space(s))
                    .map(|s| s.chars().count())
                    .sum()
            };
            let total = weight(&lk) + weight(&rk);
            let same: usize = ops
                .iter()
                .filter(|op| op.tag() == DiffTag::Equal)
                .map(|op| weight(&lk[op.old_range()]))
                .sum();
            if total == 0 {
                1.0
            } else {
                (2 * same) as f32 / total as f32
            }
        }
    };
    if ratio < INLINE_MIN_RATIO {
        return (None, None);
    }

    let mut lflag = vec![false; lt.len()];
    let mut rflag = vec![false; rt.len()];
    let mut lchanged = vec![false; lv.len()];
    let mut rchanged = vec![false; rv.len()];
    for op in &ops {
        if op.tag() != DiffTag::Equal {
            mark(&mut lchanged, op.old_range());
            mark(&mut rchanged, op.new_range());
        }
    }
    cleanup(&lk, &mut lchanged, opts.precision);
    cleanup(&rk, &mut rchanged, opts.precision);
    for (k, &i) in lv.iter().enumerate() {
        lflag[i] = lchanged[k];
    }
    for (k, &i) in rv.iter().enumerate() {
        rflag[i] = rchanged[k];
    }
    (Some(segments(&lt, &lflag)), Some(segments(&rt, &rflag)))
}

fn mark(flags: &mut [bool], range: Range<usize>) {
    flags[range].fill(true);
}

/// Absorbs tiny unchanged islands between two changes to reduce visual noise.
fn cleanup(tokens: &[Cow<str>], flags: &mut [bool], precision: Precision) {
    let mut i = 0;
    while i < flags.len() {
        if flags[i] {
            i += 1;
            continue;
        }
        let start = i;
        while i < flags.len() && !flags[i] {
            i += 1;
        }
        if start == 0 || i == flags.len() {
            continue;
        }
        let island = &tokens[start..i];
        let absorb = match precision {
            Precision::Char => island.len() <= 1,
            Precision::Word => island.iter().all(|t| is_space(t)),
        };
        if absorb {
            flags[start..i].fill(true);
        }
    }
}

fn segments(tokens: &[&str], flags: &[bool]) -> Vec<Segment> {
    let mut out: Vec<Segment> = Vec::new();
    for (t, &changed) in tokens.iter().zip(flags) {
        match out.last_mut() {
            Some(prev) if prev.changed == changed => prev.text.push_str(t),
            _ => out.push(Segment {
                text: (*t).to_string(),
                changed,
            }),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(l: &str, r: &str) -> DiffResult {
        compute(l, r, &DiffOptions::default())
    }

    fn changed(inline: &Inline) -> Vec<String> {
        inline
            .as_ref()
            .unwrap()
            .iter()
            .filter(|s| s.changed)
            .map(|s| s.text.clone())
            .collect()
    }

    fn joined(inline: &Inline) -> String {
        inline.as_ref().unwrap().iter().map(|s| s.text.as_str()).collect()
    }

    #[test]
    fn identical_and_empty() {
        assert!(d("", "").blocks.is_empty());
        let res = d("a\nb", "a\nb");
        assert_eq!(res.stats, Stats::default());
        assert_eq!(res.blocks.len(), 1);
        assert_eq!(res.blocks[0].kind, BlockKind::Equal);
    }

    #[test]
    fn groups_consecutive_changes() {
        let res = d("a\nb\nc\nd", "a\nx\ny\nz\nd");
        assert_eq!(res.blocks.len(), 3);
        let b = &res.blocks[1];
        assert_eq!((b.left_start, b.left_len, b.right_start, b.right_len), (1, 2, 1, 3));
        assert_eq!(res.stats, Stats { added: 3, removed: 2, changes: 1 });
    }

    #[test]
    fn pure_insertion_and_deletion() {
        let res = d("a\nc", "a\nb\nc");
        let b = &res.blocks[1];
        assert_eq!((b.left_start, b.left_len, b.right_start, b.right_len), (1, 0, 1, 1));
        let res = d("", "only");
        assert_eq!(res.stats, Stats { added: 1, removed: 0, changes: 1 });
    }

    #[test]
    fn blocks_cover_all_lines() {
        let l: String = (0..500).map(|i| format!("line {}\n", i % 37)).collect();
        let r: String = (0..450).map(|i| format!("line {}\n", i % 41)).collect();
        let res = d(&l, &r);
        let (mut li, mut ri) = (0, 0);
        for b in &res.blocks {
            assert_eq!((b.left_start, b.right_start), (li, ri));
            li += b.left_len;
            ri += b.right_len;
        }
        assert_eq!((li, ri), (split_lines(&l).len(), split_lines(&r).len()));
    }

    #[test]
    fn word_and_char_precision() {
        let (l, r) = ("invoice INV-2026-0431 paid", "invoice INV-2026-0413 paid");
        let res = d(l, r);
        assert_eq!(changed(&res.blocks[0].left_inline[0]), ["0431"]);
        let opts = DiffOptions { precision: Precision::Char, ..Default::default() };
        let res = compute("total: 21.11 usd", "total: 23.11 usd", &opts);
        assert_eq!(changed(&res.blocks[0].left_inline[0]), ["1"]);
        assert_eq!(changed(&res.blocks[0].right_inline[0]), ["3"]);
    }

    #[test]
    fn vietnamese_and_emoji() {
        let l = "Hôm nay trời đẹp 👨‍👩‍👧 quá";
        let r = "Hôm nay trời mưa 👨‍👩‍👧 quá";
        let res = d(l, r);
        let b = &res.blocks[0];
        assert_eq!(changed(&b.left_inline[0]), ["đẹp"]);
        assert_eq!(changed(&b.right_inline[0]), ["mưa"]);
        assert_eq!(joined(&b.left_inline[0]), l);
        assert_eq!(joined(&b.right_inline[0]), r);

        let opts = DiffOptions { precision: Precision::Char, ..Default::default() };
        let res = compute("xin chào bạn 👍🏽 nhé", "xin chào bạn 👍🏿 nhé", &opts);
        assert_eq!(changed(&res.blocks[0].left_inline[0]), ["👍🏽"]);
    }

    #[test]
    fn unrelated_lines_have_no_inline() {
        let res = d("completely different", "xyz 123");
        assert_eq!(res.blocks[0].left_inline[0], None);
    }

    #[test]
    fn ignore_options() {
        let ws = DiffOptions { ignore_whitespace: true, ..Default::default() };
        assert_eq!(compute("  a = 1\n", "a=1\n  ", &ws).stats.changes, 0);
        let case = DiffOptions { ignore_case: true, ..Default::default() };
        assert_eq!(compute("VIỆT Nam", "việt NAM", &case).stats.changes, 0);

        let res = compute("  the quick brown fox", "the slow  brown fox", &ws);
        assert_eq!(changed(&res.blocks[0].left_inline[0]), ["quick"]);
        assert_eq!(joined(&res.blocks[0].right_inline[0]), "the slow  brown fox");

        let res = compute("The Quick Brown Fox", "the slow brown fox", &case);
        assert_eq!(changed(&res.blocks[0].left_inline[0]), ["Quick"]);
    }
}

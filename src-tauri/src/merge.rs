use serde::{Deserialize, Serialize};

use crate::diff::split_lines;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Direction {
    LeftToRight,
    RightToLeft,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeRequest {
    pub left_start: usize,
    pub left_len: usize,
    pub right_start: usize,
    pub right_len: usize,
    pub direction: Direction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Merged {
    pub left: String,
    pub right: String,
}

fn splice(
    target: &[&str],
    t_start: usize,
    t_len: usize,
    source: &[&str],
    s_start: usize,
    s_len: usize,
) -> Result<String, String> {
    let check = |start: usize, len: usize, total: usize| {
        start
            .checked_add(len)
            .filter(|&end| end <= total)
            .ok_or_else(|| "Merge range is out of bounds".to_string())
    };
    let t_end = check(t_start, t_len, target.len())?;
    let s_end = check(s_start, s_len, source.len())?;
    let mut out = Vec::with_capacity(target.len() - t_len + s_len);
    out.extend_from_slice(&target[..t_start]);
    out.extend_from_slice(&source[s_start..s_end]);
    out.extend_from_slice(&target[t_end..]);
    Ok(out.join("\n"))
}

pub fn apply(left: &str, right: &str, req: &MergeRequest) -> Result<Merged, String> {
    let (l, r) = (split_lines(left), split_lines(right));
    Ok(match req.direction {
        Direction::LeftToRight => Merged {
            left: left.to_string(),
            right: splice(&r, req.right_start, req.right_len, &l, req.left_start, req.left_len)?,
        },
        Direction::RightToLeft => Merged {
            left: splice(&l, req.left_start, req.left_len, &r, req.right_start, req.right_len)?,
            right: right.to_string(),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diff::{BlockKind, DiffOptions, compute};

    fn merge_first(l: &str, r: &str, direction: Direction) -> Merged {
        let res = compute(l, r, &DiffOptions::default());
        let b = res.blocks.iter().find(|b| b.kind == BlockKind::Change).unwrap();
        let req = MergeRequest {
            left_start: b.left_start,
            left_len: b.left_len,
            right_start: b.right_start,
            right_len: b.right_len,
            direction,
        };
        apply(l, r, &req).unwrap()
    }

    #[test]
    fn merges_both_directions() {
        let cases = [
            ("a\nb\nc", "a\nX\nc"),
            ("a\nc", "a\nb\nc"),
            ("a\nb\nc", "a\nc"),
            ("", "xin chào\nbạn"),
            ("head\na", "a"),
            ("a\n", "a"),
            ("a", "a\ntail\n"),
        ];
        for (l, r) in cases {
            let m = merge_first(l, r, Direction::LeftToRight);
            assert_eq!((m.left.as_str(), m.right.as_str()), (l, l));
            let m = merge_first(l, r, Direction::RightToLeft);
            assert_eq!((m.left.as_str(), m.right.as_str()), (r, r));
        }
    }

    #[test]
    fn only_touches_one_block() {
        let m = merge_first("1\na\n2", "9\na\n8", Direction::RightToLeft);
        assert_eq!(m.left, "9\na\n2");
        assert_eq!(m.right, "9\na\n8");
    }

    #[test]
    fn rejects_bad_range() {
        let req = MergeRequest {
            left_start: 5,
            left_len: 1,
            right_start: 0,
            right_len: 0,
            direction: Direction::LeftToRight,
        };
        assert!(apply("a", "b", &req).is_err());
    }
}

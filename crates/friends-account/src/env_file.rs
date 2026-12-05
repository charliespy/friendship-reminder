//! Reading a `.env` file. This file uses nothing outside the standard library, because the app's
//! build script (`src-tauri/build.rs`) includes it too: the settings built into the app and the
//! debug builds' fallback then read `.env.local` the same way.

/// The value of `key` in a `.env` file: `KEY=value`, optionally after `export`, optionally quoted, with
/// `#` comments on their own line or after an unquoted value. The last one wins, as when the shell
/// reads the file (`. ./.env.local`).
pub fn env_file_value(text: &str, key: &str) -> Option<String> {
    text.lines().rev().find_map(|line| {
        let line = line.trim();
        let line = line.strip_prefix("export ").unwrap_or(line);
        let (k, v) = line.split_once('=')?;
        if k.trim() != key {
            return None;
        }
        let v = v.trim();
        let quoted = ['"', '\''].into_iter().find_map(|q| {
            v.strip_prefix(q)
                .and_then(|rest| rest.split_once(q))
                .map(|(inner, _)| inner)
        });
        let value = quoted.unwrap_or_else(|| {
            // As in the shell, `#` starts a comment at the start of the value or after a space or tab
            // (`KEY= # off` is empty), but not inside a word (`https://x/#a`).
            let comment = v
                .char_indices()
                .find(|&(i, c)| c == '#' && (i == 0 || v[..i].ends_with(char::is_whitespace)))
                .map_or(v.len(), |(i, _)| i);
            v[..comment].trim()
        });
        Some(value.to_string())
    })
}

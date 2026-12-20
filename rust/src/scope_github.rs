use std::collections::{HashMap, HashSet};
use std::env;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::scope::ScopeRepo;

const GH_BIN_ENV: &str = "GIT_SCOPE_GH_BIN";
const CACHE_TTL: Duration = Duration::from_secs(60);
const MAX_CONCURRENT_GH_WORKERS: usize = 6;

const GRAPHQL_REPO_QUERY: &str = r#"
query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    url
    description
    visibility
    isPrivate
    isArchived
    isFork
    stargazerCount
    forkCount
    watchers { totalCount }
    pushedAt
    updatedAt
    primaryLanguage { name color }
    licenseInfo { spdxId name }
    defaultBranchRef {
      name
      target { oid }
    }
    openPullRequests: pullRequests(states: OPEN, first: 10, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        number
        title
        url
        isDraft
        headRefName
        reviewDecision
        updatedAt
        author { login }
      }
    }
    openIssues: issues(states: OPEN, first: 10, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        number
        title
        url
        updatedAt
        author { login }
        labels(first: 5) {
          nodes { name color }
        }
      }
    }
    latestRelease {
      tagName
      name
      url
      publishedAt
      createdAt
      isPrerelease
      isDraft
      tagCommit { oid }
    }
    releases(first: 1, orderBy: {field: CREATED_AT, direction: DESC}) {
      totalCount
      nodes {
        tagName
        name
        url
        publishedAt
        createdAt
        isPrerelease
        isDraft
        tagCommit { oid }
      }
    }
    tags: refs(refPrefix: "refs/tags/", first: 1, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) {
      nodes { name }
    }
  }
}
"#;

// ---------------------------------------------------------------------------
// DTOs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRemoteRefDto {
    pub host: String,
    pub owner: String,
    pub repo: String,
    pub slug: String,
    pub web_url: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubReleaseDto {
    pub tag_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    pub is_prerelease: bool,
    pub is_draft: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_commitish: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubPullRequestDto {
    pub number: u64,
    pub title: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub is_draft: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head_ref_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub review_decision: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubIssueLabelDto {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubIssueDto {
    pub number: u64,
    pub title: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub labels: Vec<GitHubIssueLabelDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubWorkflowStatusDto {
    pub workflow_id: u64,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workflow_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_number: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conclusion: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub event: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head_branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head_sha: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRepoMetricsDto {
    pub name_with_owner: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visibility: Option<String>,
    pub is_private: bool,
    pub is_archived: bool,
    pub is_fork: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub primary_branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_branch_oid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub primary_language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub primary_language_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    pub stargazer_count: u64,
    pub fork_count: u64,
    pub watcher_count: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pushed_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub open_pr_count: u64,
    pub open_prs: Vec<GitHubPullRequestDto>,
    pub open_issue_count: u64,
    pub open_issues: Vec<GitHubIssueDto>,
    pub release_count: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_release: Option<GitHubReleaseDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_tag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commits_since_release: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commits_since_release_base: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compare_since_release_url: Option<String>,
    pub workflows: Vec<GitHubWorkflowStatusDto>,
    pub ci_summary: String,
    pub fetched_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRepoEntryDto {
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_path: Option<String>,
    pub depth: usize,
    pub is_root: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repo_path: Option<String>,
    pub initialized: bool,
    pub dirty: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_head_oid: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submodule_status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub github: Option<GitHubRemoteRefDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<GitHubRepoMetricsDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubSnapshotDto {
    pub supported: bool,
    pub gh_available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gh_version: Option<String>,
    pub gh_authenticated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gh_account: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gh_error: Option<String>,
    pub repo_path: String,
    pub repo_name: String,
    pub fetched_at: u64,
    pub from_cache: bool,
    pub total_repos: usize,
    pub github_repos: usize,
    pub repos: Vec<GitHubRepoEntryDto>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshGitHubRequest {
    #[serde(default)]
    pub target: Option<String>,
}

// ---------------------------------------------------------------------------
// Remote URL parsing
// ---------------------------------------------------------------------------

fn is_github_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    lower == "github.com" || lower.ends_with(".github.com") || lower.starts_with("github.")
}

fn normalize_github_host(host: &str) -> String {
    let lower = host.trim().to_ascii_lowercase();
    if lower == "ssh.github.com" {
        "github.com".to_owned()
    } else {
        lower
    }
}

/// Parses a Git remote URL and returns GitHub `(host, owner, repo)` if it points to GitHub.
///
/// Supports:
/// - `https://github.com/owner/repo.git`
/// - `https://user@github.com/owner/repo`
/// - `http://github.com/owner/repo.git`
/// - `git@github.com:owner/repo.git`
/// - `ssh://git@github.com/owner/repo.git`
/// - `ssh://git@ssh.github.com:443/owner/repo.git`
/// - `git://github.com/owner/repo.git`
/// - GitHub Enterprise hosts (`github.example.com`, `foo.github.com`)
pub fn parse_github_remote_url(raw: &str, source: &str) -> Option<GitHubRemoteRefDto> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let (raw_host, raw_path) = if let Some(idx) = trimmed.find("://") {
        let rest = &trimmed[idx + 3..];
        let (authority, path_part) = rest.split_once('/')?;
        // Strip optional userinfo (`user@` or `user:pass@`)
        let host_port = authority
            .rsplit_once('@')
            .map(|(_, h)| h)
            .unwrap_or(authority);
        // Strip optional `:port`
        let host = host_port
            .split_once(':')
            .map(|(h, _)| h)
            .unwrap_or(host_port);
        (host, path_part)
    } else if !trimmed.starts_with('/') && !trimmed.starts_with('.') {
        // SCP-like syntax: `[user@]host:owner/repo[.git]`
        let (left, path_part) = trimmed.split_once(':')?;
        // Avoid mis-parsing Windows drive paths like `C:\foo`
        if left.len() <= 1 || path_part.starts_with('\\') {
            return None;
        }
        let host = left.rsplit_once('@').map(|(_, h)| h).unwrap_or(left);
        (host, path_part)
    } else {
        return None;
    };

    if !is_github_host(raw_host) {
        return None;
    }

    let cleaned_path = raw_path
        .trim_matches('/')
        .split('?')
        .next()
        .unwrap_or("")
        .split('#')
        .next()
        .unwrap_or("");
    let cleaned_path = cleaned_path.strip_suffix(".git").unwrap_or(cleaned_path);
    let cleaned_path = cleaned_path.trim_end_matches('/');

    let mut segments = cleaned_path.split('/').filter(|s| !s.is_empty());
    let owner = segments.next()?.trim();
    let repo = segments.next()?.trim();
    if owner.is_empty() || repo.is_empty() {
        return None;
    }
    // Reject extra path segments that don't look like a repository root
    if segments.next().is_some() {
        return None;
    }

    let host = normalize_github_host(raw_host);
    let slug = format!("{owner}/{repo}");
    let web_url = format!("https://{host}/{owner}/{repo}");

    Some(GitHubRemoteRefDto {
        host,
        owner: owner.to_owned(),
        repo: repo.to_owned(),
        slug,
        web_url,
        source: source.to_owned(),
    })
}

fn percent_encode_path_segment(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

// ---------------------------------------------------------------------------
// gh CLI execution & JSON parsing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
struct GhCliStatus {
    bin: String,
    available: bool,
    version: Option<String>,
    authenticated: bool,
    account: Option<String>,
    error: Option<String>,
}

fn resolve_gh_bin() -> String {
    env::var(GH_BIN_ENV)
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "gh".to_owned())
}

fn run_gh(bin: &str, args: &[String]) -> Result<(bool, String, String), String> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .env("GH_PROMPT_DISABLED", "1")
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to invoke `{bin}`: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    Ok((output.status.success(), stdout, stderr))
}

fn parse_gh_version(stdout: &str) -> Option<String> {
    let first = stdout.lines().next()?.trim();
    if first.is_empty() {
        return None;
    }
    // e.g. "gh version 2.45.0 (2025-07-18 ...)"
    let rest = first.strip_prefix("gh version ").unwrap_or(first);
    let version = rest.split_whitespace().next().unwrap_or(rest).trim();
    if version.is_empty() {
        None
    } else {
        Some(version.to_owned())
    }
}

fn parse_gh_auth_account(text: &str) -> Option<String> {
    for line in text.lines() {
        let trimmed = line.trim();
        // Matches: "Logged in to github.com account <user> (...)" or "Logged in to github.com as <user> (...)"
        if let Some(idx) = trimmed.find(" account ") {
            let after = &trimmed[idx + " account ".len()..];
            if let Some(user) = after.split_whitespace().next() {
                let cleaned = user.trim_matches(|c| c == '(' || c == ')' || c == ',');
                if !cleaned.is_empty() {
                    return Some(cleaned.to_owned());
                }
            }
        }
        if let Some(idx) = trimmed.find(" as ") {
            if trimmed.to_ascii_lowercase().contains("logged in") {
                let after = &trimmed[idx + " as ".len()..];
                if let Some(user) = after.split_whitespace().next() {
                    let cleaned = user.trim_matches(|c| c == '(' || c == ')' || c == ',');
                    if !cleaned.is_empty() {
                        return Some(cleaned.to_owned());
                    }
                }
            }
        }
    }
    None
}

fn probe_gh_cli() -> GhCliStatus {
    let bin = resolve_gh_bin();
    let version_res = run_gh(&bin, &["--version".to_owned()]);
    let version = match version_res {
        Ok((true, stdout, _)) => parse_gh_version(&stdout),
        Ok((false, _, stderr)) => {
            return GhCliStatus {
                bin,
                available: false,
                version: None,
                authenticated: false,
                account: None,
                error: Some(if stderr.trim().is_empty() {
                    "gh CLI exited with a non-zero status.".to_owned()
                } else {
                    stderr.trim().to_owned()
                }),
            };
        }
        Err(e) => {
            return GhCliStatus {
                bin,
                available: false,
                version: None,
                authenticated: false,
                account: None,
                error: Some(format!(
                    "GitHub CLI (`gh`) was not found on PATH ({e}). Install `gh` and run `gh auth login`."
                )),
            };
        }
    };

    match run_gh(&bin, &["auth".to_owned(), "status".to_owned()]) {
        Ok((true, stdout, stderr)) => {
            let combined = format!("{stdout}\n{stderr}");
            let account = parse_gh_auth_account(&combined);
            GhCliStatus {
                bin,
                available: true,
                version,
                authenticated: true,
                account,
                error: None,
            }
        }
        Ok((false, stdout, stderr)) => {
            let msg = if !stderr.trim().is_empty() {
                stderr.trim().to_owned()
            } else if !stdout.trim().is_empty() {
                stdout.trim().to_owned()
            } else {
                "GitHub CLI is not authenticated. Run `gh auth login` to enable GitHub integration."
                    .to_owned()
            };
            GhCliStatus {
                bin,
                available: true,
                version,
                authenticated: false,
                account: None,
                error: Some(msg),
            }
        }
        Err(e) => GhCliStatus {
            bin,
            available: true,
            version,
            authenticated: false,
            account: None,
            error: Some(e),
        },
    }
}

fn gh_api_args(host: &str, extra: Vec<String>) -> Vec<String> {
    let mut args = vec!["api".to_owned()];
    if !host.is_empty() && !host.eq_ignore_ascii_case("github.com") {
        args.push("--hostname".to_owned());
        args.push(host.to_owned());
    }
    args.extend(extra);
    args
}

fn json_str(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

fn parse_release_value(v: &Value) -> Option<GitHubReleaseDto> {
    let tag_name = json_str(v, "tagName").or_else(|| json_str(v, "tag_name"))?;
    Some(GitHubReleaseDto {
        tag_name,
        name: json_str(v, "name"),
        url: json_str(v, "url").or_else(|| json_str(v, "html_url")),
        published_at: json_str(v, "publishedAt").or_else(|| json_str(v, "published_at")),
        created_at: json_str(v, "createdAt").or_else(|| json_str(v, "created_at")),
        is_prerelease: v
            .get("isPrerelease")
            .or_else(|| v.get("prerelease"))
            .and_then(|x| x.as_bool())
            .unwrap_or(false),
        is_draft: v
            .get("isDraft")
            .or_else(|| v.get("draft"))
            .and_then(|x| x.as_bool())
            .unwrap_or(false),
        target_commitish: v
            .pointer("/tagCommit/oid")
            .and_then(|x| x.as_str())
            .map(ToOwned::to_owned)
            .or_else(|| json_str(v, "targetCommitish"))
            .or_else(|| json_str(v, "target_commitish")),
    })
}

fn compute_ci_summary(workflows: &[GitHubWorkflowStatusDto]) -> String {
    let mut has_any = false;
    let mut has_failing = false;
    let mut has_running = false;
    let mut has_passing = false;

    for wf in workflows {
        let status = wf.status.as_deref().unwrap_or("");
        let conclusion = wf.conclusion.as_deref().unwrap_or("");
        if status.is_empty() && conclusion.is_empty() {
            continue;
        }
        has_any = true;
        if matches!(
            conclusion,
            "failure" | "timed_out" | "startup_failure" | "action_required"
        ) {
            has_failing = true;
        } else if matches!(
            status,
            "in_progress" | "queued" | "waiting" | "pending" | "requested"
        ) {
            has_running = true;
        } else if conclusion == "success" {
            has_passing = true;
        }
    }

    if !has_any {
        "none".to_owned()
    } else if has_failing {
        "failing".to_owned()
    } else if has_running {
        "running".to_owned()
    } else if has_passing {
        "passing".to_owned()
    } else {
        "neutral".to_owned()
    }
}

fn parse_workflows_and_runs(
    workflows_json: Option<&Value>,
    runs_json: Option<&Value>,
    web_url: &str,
) -> Vec<GitHubWorkflowStatusDto> {
    // Index latest run per workflow_id (GitHub returns runs newest-first)
    let mut latest_run_by_workflow: HashMap<u64, &Value> = HashMap::new();
    let mut orphan_runs: Vec<(u64, &Value)> = Vec::new();

    if let Some(runs) = runs_json
        .and_then(|v| v.get("workflow_runs"))
        .and_then(|v| v.as_array())
    {
        for run in runs {
            let Some(wf_id) = run.get("workflow_id").and_then(|x| x.as_u64()) else {
                continue;
            };
            latest_run_by_workflow.entry(wf_id).or_insert(run);
        }
    }

    let mut result = Vec::new();
    let mut seen_ids = HashSet::new();

    if let Some(workflows) = workflows_json
        .and_then(|v| v.get("workflows"))
        .and_then(|v| v.as_array())
    {
        for wf in workflows {
            let Some(id) = wf.get("id").and_then(|x| x.as_u64()) else {
                continue;
            };
            seen_ids.insert(id);
            let name = json_str(wf, "name").unwrap_or_else(|| format!("Workflow #{id}"));
            let path = json_str(wf, "path");
            let state = json_str(wf, "state");
            let workflow_url = json_str(wf, "html_url").or_else(|| {
                path.as_ref().map(|p| {
                    let filename = p.rsplit('/').next().unwrap_or(p);
                    format!("{web_url}/actions/workflows/{filename}")
                })
            });

            let run = latest_run_by_workflow.get(&id).copied();
            result.push(build_workflow_status(
                id,
                name,
                path,
                state,
                workflow_url,
                run,
            ));
        }
    }

    // Include any runs whose workflow_id wasn't in the workflows list
    for (wf_id, run) in &latest_run_by_workflow {
        if !seen_ids.contains(wf_id) {
            orphan_runs.push((*wf_id, *run));
        }
    }
    orphan_runs.sort_by_key(|(id, _)| *id);
    for (wf_id, run) in orphan_runs {
        let name = json_str(run, "name").unwrap_or_else(|| format!("Workflow #{wf_id}"));
        let path = json_str(run, "path");
        result.push(build_workflow_status(
            wf_id,
            name,
            path,
            None,
            None,
            Some(run),
        ));
    }

    // Sort: failing first, then running, then passing, then active without runs, then name
    result.sort_by(|a, b| {
        let rank = |wf: &GitHubWorkflowStatusDto| -> u8 {
            match wf.conclusion.as_deref() {
                Some("failure" | "timed_out" | "startup_failure" | "action_required") => 0,
                _ => match wf.status.as_deref() {
                    Some("in_progress" | "queued" | "waiting" | "pending" | "requested") => 1,
                    Some(_) => 2,
                    None => 3,
                },
            }
        };
        rank(a).cmp(&rank(b)).then_with(|| a.name.cmp(&b.name))
    });

    result
}

fn build_workflow_status(
    workflow_id: u64,
    name: String,
    path: Option<String>,
    state: Option<String>,
    workflow_url: Option<String>,
    run: Option<&Value>,
) -> GitHubWorkflowStatusDto {
    GitHubWorkflowStatusDto {
        workflow_id,
        name,
        path,
        state,
        workflow_url,
        run_id: run.and_then(|r| r.get("id")).and_then(|x| x.as_u64()),
        run_number: run
            .and_then(|r| r.get("run_number"))
            .and_then(|x| x.as_u64()),
        status: run.and_then(|r| json_str(r, "status")),
        conclusion: run.and_then(|r| json_str(r, "conclusion")),
        event: run.and_then(|r| json_str(r, "event")),
        head_branch: run.and_then(|r| json_str(r, "head_branch")),
        head_sha: run
            .and_then(|r| json_str(r, "head_sha"))
            .map(|s| s.chars().take(7).collect()),
        display_title: run.and_then(|r| json_str(r, "display_title")),
        updated_at: run
            .and_then(|r| json_str(r, "updated_at").or_else(|| json_str(r, "created_at"))),
        run_url: run.and_then(|r| json_str(r, "html_url")),
    }
}

fn fetch_repo_metrics_via_gh(
    bin: &str,
    remote: &GitHubRemoteRefDto,
) -> Result<GitHubRepoMetricsDto, String> {
    let gql_args = gh_api_args(
        &remote.host,
        vec![
            "graphql".to_owned(),
            "-f".to_owned(),
            format!("query={GRAPHQL_REPO_QUERY}"),
            "-f".to_owned(),
            format!("owner={}", remote.owner),
            "-f".to_owned(),
            format!("name={}", remote.repo),
        ],
    );

    let (ok, stdout, stderr) = run_gh(bin, &gql_args)?;
    if !ok {
        let msg = stderr.trim();
        return Err(if msg.is_empty() {
            format!("gh graphql failed for {}", remote.slug)
        } else {
            msg.to_owned()
        });
    }

    let root_val: Value = serde_json::from_str(&stdout).map_err(|e| {
        format!(
            "Failed to parse GitHub GraphQL response for {}: {e}",
            remote.slug
        )
    })?;

    if let Some(errors) = root_val.get("errors").and_then(|e| e.as_array()) {
        if !errors.is_empty()
            && root_val
                .pointer("/data/repository")
                .map(|v| v.is_null())
                .unwrap_or(true)
        {
            let msg = errors
                .iter()
                .filter_map(|e| e.get("message").and_then(|m| m.as_str()))
                .collect::<Vec<_>>()
                .join("; ");
            return Err(if msg.is_empty() {
                format!("GitHub GraphQL error for {}", remote.slug)
            } else {
                msg
            });
        }
    }

    let repo_val = root_val
        .pointer("/data/repository")
        .filter(|v| !v.is_null())
        .ok_or_else(|| format!("Repository {} not found on GitHub.", remote.slug))?;

    let name_with_owner =
        json_str(repo_val, "nameWithOwner").unwrap_or_else(|| remote.slug.clone());
    let url = json_str(repo_val, "url").unwrap_or_else(|| remote.web_url.clone());
    let description = json_str(repo_val, "description");
    let visibility = json_str(repo_val, "visibility").map(|v| v.to_ascii_lowercase());
    let is_private = repo_val
        .get("isPrivate")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);
    let is_archived = repo_val
        .get("isArchived")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);
    let is_fork = repo_val
        .get("isFork")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);
    let stargazer_count = repo_val
        .get("stargazerCount")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let fork_count = repo_val
        .get("forkCount")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let watcher_count = repo_val
        .pointer("/watchers/totalCount")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let pushed_at = json_str(repo_val, "pushedAt");
    let updated_at = json_str(repo_val, "updatedAt");

    let primary_language = repo_val
        .pointer("/primaryLanguage/name")
        .and_then(|x| x.as_str())
        .map(ToOwned::to_owned);
    let primary_language_color = repo_val
        .pointer("/primaryLanguage/color")
        .and_then(|x| x.as_str())
        .map(ToOwned::to_owned);
    let license = repo_val
        .pointer("/licenseInfo/spdxId")
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty() && *s != "NOASSERTION")
        .or_else(|| {
            repo_val
                .pointer("/licenseInfo/name")
                .and_then(|x| x.as_str())
        })
        .map(ToOwned::to_owned);

    let primary_branch = repo_val
        .pointer("/defaultBranchRef/name")
        .and_then(|x| x.as_str())
        .map(ToOwned::to_owned);
    let default_branch_oid = repo_val
        .pointer("/defaultBranchRef/target/oid")
        .and_then(|x| x.as_str())
        .map(ToOwned::to_owned);

    let open_pr_count = repo_val
        .pointer("/openPullRequests/totalCount")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let open_prs = repo_val
        .pointer("/openPullRequests/nodes")
        .and_then(|x| x.as_array())
        .map(|nodes| {
            nodes
                .iter()
                .filter_map(|pr| {
                    let number = pr.get("number")?.as_u64()?;
                    let title = json_str(pr, "title")?;
                    let pr_url =
                        json_str(pr, "url").unwrap_or_else(|| format!("{url}/pull/{number}"));
                    Some(GitHubPullRequestDto {
                        number,
                        title,
                        url: pr_url,
                        author: pr
                            .pointer("/author/login")
                            .and_then(|x| x.as_str())
                            .map(ToOwned::to_owned),
                        is_draft: pr.get("isDraft").and_then(|x| x.as_bool()).unwrap_or(false),
                        head_ref_name: json_str(pr, "headRefName"),
                        review_decision: json_str(pr, "reviewDecision"),
                        updated_at: json_str(pr, "updatedAt"),
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let open_issue_count = repo_val
        .pointer("/openIssues/totalCount")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let open_issues = repo_val
        .pointer("/openIssues/nodes")
        .and_then(|x| x.as_array())
        .map(|nodes| {
            nodes
                .iter()
                .filter_map(|issue| {
                    let number = issue.get("number")?.as_u64()?;
                    let title = json_str(issue, "title")?;
                    let issue_url =
                        json_str(issue, "url").unwrap_or_else(|| format!("{url}/issues/{number}"));
                    let labels = issue
                        .pointer("/labels/nodes")
                        .and_then(|x| x.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|l| {
                                    Some(GitHubIssueLabelDto {
                                        name: json_str(l, "name")?,
                                        color: json_str(l, "color"),
                                    })
                                })
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();
                    Some(GitHubIssueDto {
                        number,
                        title,
                        url: issue_url,
                        author: issue
                            .pointer("/author/login")
                            .and_then(|x| x.as_str())
                            .map(ToOwned::to_owned),
                        updated_at: json_str(issue, "updatedAt"),
                        labels,
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let release_count = repo_val
        .pointer("/releases/totalCount")
        .and_then(|x| x.as_u64())
        .unwrap_or(0);
    let latest_release = repo_val
        .get("latestRelease")
        .and_then(parse_release_value)
        .or_else(|| {
            repo_val
                .pointer("/releases/nodes/0")
                .and_then(parse_release_value)
        });
    let latest_tag = repo_val
        .pointer("/tags/nodes/0/name")
        .and_then(|x| x.as_str())
        .map(ToOwned::to_owned);

    // Fetch Actions workflows, recent workflow runs, and commits-since-release comparison in parallel
    let compare_base = latest_release
        .as_ref()
        .map(|r| r.tag_name.clone())
        .or_else(|| latest_tag.clone());
    let primary_branch_clone = primary_branch.clone();

    let (workflows_json, runs_json, compare_res) = std::thread::scope(|s| {
        let wf_handle = s.spawn(|| {
            let endpoint = format!(
                "repos/{}/{}/actions/workflows?per_page=100",
                remote.owner, remote.repo
            );
            let args = gh_api_args(&remote.host, vec![endpoint]);
            run_gh(bin, &args)
                .ok()
                .filter(|(ok, _, _)| *ok)
                .and_then(|(_, out, _)| serde_json::from_str::<Value>(&out).ok())
        });

        let runs_handle = s.spawn(|| {
            let endpoint = format!(
                "repos/{}/{}/actions/runs?per_page=50",
                remote.owner, remote.repo
            );
            let args = gh_api_args(&remote.host, vec![endpoint]);
            run_gh(bin, &args)
                .ok()
                .filter(|(ok, _, _)| *ok)
                .and_then(|(_, out, _)| serde_json::from_str::<Value>(&out).ok())
        });

        let compare_handle = s.spawn(|| -> Option<(u64, String, Option<String>)> {
            let base = compare_base.as_deref()?;
            let head = primary_branch_clone.as_deref()?;
            let base_enc = percent_encode_path_segment(base);
            let head_enc = percent_encode_path_segment(head);
            let endpoint = format!(
                "repos/{}/{}/compare/{base_enc}...{head_enc}",
                remote.owner, remote.repo
            );
            let args = gh_api_args(&remote.host, vec![endpoint]);
            let (ok, out, _) = run_gh(bin, &args).ok()?;
            if !ok {
                return None;
            }
            let val: Value = serde_json::from_str(&out).ok()?;
            let ahead_by = val.get("ahead_by")?.as_u64()?;
            let html_url = json_str(&val, "html_url");
            Some((ahead_by, base.to_owned(), html_url))
        });

        (
            wf_handle.join().ok().flatten(),
            runs_handle.join().ok().flatten(),
            compare_handle.join().ok().flatten(),
        )
    });

    let workflows = parse_workflows_and_runs(workflows_json.as_ref(), runs_json.as_ref(), &url);
    let ci_summary = compute_ci_summary(&workflows);

    let (commits_since_release, commits_since_release_base, compare_since_release_url) =
        match compare_res {
            Some((ahead, base, cmp_url)) => (Some(ahead), Some(base), cmp_url),
            None => (None, compare_base, None),
        };

    let fetched_at = now_unix_secs();

    Ok(GitHubRepoMetricsDto {
        name_with_owner,
        url,
        description,
        visibility,
        is_private,
        is_archived,
        is_fork,
        primary_branch,
        default_branch_oid,
        primary_language,
        primary_language_color,
        license,
        stargazer_count,
        fork_count,
        watcher_count,
        pushed_at,
        updated_at,
        open_pr_count,
        open_prs,
        open_issue_count,
        open_issues,
        release_count,
        latest_release,
        latest_tag,
        commits_since_release,
        commits_since_release_base,
        compare_since_release_url,
        workflows,
        ci_summary,
        fetched_at,
    })
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn git_output_in(dir: &Path, args: &[&str]) -> Option<String> {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn origin_url_only_in(dir: &Path) -> Option<String> {
    git_output_in(dir, &["config", "--get", "remote.origin.url"])
}

// ---------------------------------------------------------------------------
// Manager & Cache
// ---------------------------------------------------------------------------

struct CachedSnapshot {
    repo_root: PathBuf,
    created_at: Instant,
    snapshot: GitHubSnapshotDto,
}

pub struct ScopeGitHubManager {
    repo: Arc<ScopeRepo>,
    cache: Mutex<Option<CachedSnapshot>>,
}

impl ScopeGitHubManager {
    pub fn new(repo: Arc<ScopeRepo>) -> Self {
        Self {
            repo,
            cache: Mutex::new(None),
        }
    }

    pub fn snapshot(&self, force_refresh: bool) -> Result<GitHubSnapshotDto, String> {
        let root = self.repo.toplevel();
        if !force_refresh {
            if let Ok(guard) = self.cache.lock() {
                if let Some(cached) = guard.as_ref() {
                    if cached.repo_root == root && cached.created_at.elapsed() < CACHE_TTL {
                        let mut snap = cached.snapshot.clone();
                        snap.from_cache = true;
                        return Ok(snap);
                    }
                }
            }
        }

        let snap = self.build_snapshot(&root)?;
        if let Ok(mut guard) = self.cache.lock() {
            *guard = Some(CachedSnapshot {
                repo_root: root,
                created_at: Instant::now(),
                snapshot: snap.clone(),
            });
        }
        Ok(snap)
    }

    pub fn refresh(&self, target: Option<&str>) -> Result<GitHubSnapshotDto, String> {
        let Some(target_id) = target.map(str::trim).filter(|s| !s.is_empty()) else {
            return self.snapshot(true);
        };

        let root = self.repo.toplevel();
        let existing = {
            let guard = self.cache.lock().ok();
            guard.and_then(|g| {
                g.as_ref()
                    .filter(|c| c.repo_root == root)
                    .map(|c| c.snapshot.clone())
            })
        };

        let Some(mut snap) = existing else {
            return self.snapshot(true);
        };

        let gh = probe_gh_cli();
        snap.gh_available = gh.available;
        snap.gh_version = gh.version.clone();
        snap.gh_authenticated = gh.authenticated;
        snap.gh_account = gh.account.clone();
        snap.gh_error = gh.error.clone();

        if !gh.available || !gh.authenticated {
            return Ok(snap);
        }

        let mut matched_remote: Option<GitHubRemoteRefDto> = None;
        for entry in &snap.repos {
            if entry.id == target_id || entry.path == target_id {
                matched_remote = entry.github.clone();
                break;
            }
        }

        let Some(remote) = matched_remote else {
            return self.snapshot(true);
        };

        let fetched = fetch_repo_metrics_via_gh(&gh.bin, &remote);
        for entry in &mut snap.repos {
            if entry.github.as_ref().is_some_and(|r| {
                r.host == remote.host && r.owner == remote.owner && r.repo == remote.repo
            }) {
                match &fetched {
                    Ok(metrics) => {
                        entry.data = Some(metrics.clone());
                        entry.error = None;
                    }
                    Err(e) => {
                        entry.error = Some(e.clone());
                    }
                }
            }
        }

        snap.fetched_at = now_unix_secs();
        snap.from_cache = false;

        if let Ok(mut guard) = self.cache.lock() {
            *guard = Some(CachedSnapshot {
                repo_root: root,
                created_at: Instant::now(),
                snapshot: snap.clone(),
            });
        }
        Ok(snap)
    }

    fn discover_entries(&self, root: &Path) -> Vec<GitHubRepoEntryDto> {
        let mut entries = Vec::new();

        // 1. Root repository
        let root_name = self.repo.repo_name();
        let root_origin = origin_url_only_in(root);
        let root_github = root_origin
            .as_deref()
            .and_then(|u| parse_github_remote_url(u, "origin"));
        let root_branch = git_output_in(root, &["symbolic-ref", "--short", "HEAD"]);
        let root_head = git_output_in(root, &["rev-parse", "--verify", "HEAD"]);
        let root_dirty = git_output_in(root, &["status", "--porcelain"]).is_some();

        entries.push(GitHubRepoEntryDto {
            id: ".".to_owned(),
            name: root_name,
            path: ".".to_owned(),
            parent_path: None,
            depth: 0,
            is_root: true,
            repo_path: Some(root.display().to_string()),
            initialized: true,
            dirty: root_dirty,
            local_branch: root_branch,
            local_head_oid: root_head,
            submodule_status: None,
            origin_url: root_origin,
            github: root_github,
            data: None,
            error: None,
        });

        // 2. All submodules recursively
        if let Ok(sub_snap) = self.repo.list_submodules() {
            for sm in sub_snap.submodules {
                let (origin_url, github) = if let Some(ref sub_repo_path) = sm.repo_path {
                    let sub_origin = origin_url_only_in(Path::new(sub_repo_path));
                    let gh_from_origin = sub_origin
                        .as_deref()
                        .and_then(|u| parse_github_remote_url(u, "origin"));
                    if gh_from_origin.is_some() {
                        (sub_origin, gh_from_origin)
                    } else if sub_origin.is_some() {
                        // Has a non-GitHub origin configured
                        (sub_origin, None)
                    } else {
                        // Initialized but no origin remote; check .gitmodules URL
                        let fallback_url = sm
                            .resolved_url
                            .clone()
                            .or_else(|| (!sm.url.is_empty()).then(|| sm.url.clone()));
                        let gh_from_gm = fallback_url
                            .as_deref()
                            .and_then(|u| parse_github_remote_url(u, "gitmodules"));
                        (fallback_url, gh_from_gm)
                    }
                } else {
                    // Uninitialized submodule: use resolved .gitmodules URL
                    let fallback_url = sm
                        .resolved_url
                        .clone()
                        .or_else(|| (!sm.url.is_empty()).then(|| sm.url.clone()));
                    let gh_from_gm = fallback_url
                        .as_deref()
                        .and_then(|u| parse_github_remote_url(u, "gitmodules"));
                    (fallback_url, gh_from_gm)
                };

                entries.push(GitHubRepoEntryDto {
                    id: sm.full_path.clone(),
                    name: sm.name,
                    path: sm.full_path,
                    parent_path: sm.parent_path,
                    depth: sm.depth + 1,
                    is_root: false,
                    repo_path: sm.repo_path,
                    initialized: sm.initialized,
                    dirty: sm.dirty,
                    local_branch: sm.checked_out_branch.or(sm.branch),
                    local_head_oid: sm.checked_out_oid.or(sm.recorded_oid),
                    submodule_status: Some(sm.status),
                    origin_url,
                    github,
                    data: None,
                    error: None,
                });
            }
        }

        entries
    }

    fn build_snapshot(&self, root: &Path) -> Result<GitHubSnapshotDto, String> {
        let mut entries = self.discover_entries(root);
        let gh = probe_gh_cli();

        let total_repos = entries.len();
        let github_repos = entries.iter().filter(|e| e.github.is_some()).count();

        if gh.available && gh.authenticated && github_repos > 0 {
            // Deduplicate unique GitHub repos by (host, owner, repo)
            let mut unique_remotes: Vec<GitHubRemoteRefDto> = Vec::new();
            let mut seen_keys: HashSet<(String, String, String)> = HashSet::new();
            for entry in &entries {
                if let Some(ref gh_ref) = entry.github {
                    let key = (
                        gh_ref.host.clone(),
                        gh_ref.owner.clone(),
                        gh_ref.repo.clone(),
                    );
                    if seen_keys.insert(key) {
                        unique_remotes.push(gh_ref.clone());
                    }
                }
            }

            // Fetch in bounded parallel batches
            type MetricsResultsMap =
                HashMap<(String, String, String), Result<GitHubRepoMetricsDto, String>>;
            let results: Mutex<MetricsResultsMap> = Mutex::new(HashMap::new());
            let work_queue: Mutex<Vec<GitHubRemoteRefDto>> = Mutex::new(unique_remotes);
            let worker_count = MAX_CONCURRENT_GH_WORKERS.min(seen_keys.len()).max(1);

            std::thread::scope(|s| {
                for _ in 0..worker_count {
                    let queue_ref = &work_queue;
                    let results_ref = &results;
                    let bin_ref = &gh.bin;
                    s.spawn(move || loop {
                        let next = {
                            let mut q = match queue_ref.lock() {
                                Ok(g) => g,
                                Err(_) => break,
                            };
                            q.pop()
                        };
                        let Some(remote) = next else {
                            break;
                        };
                        let key = (
                            remote.host.clone(),
                            remote.owner.clone(),
                            remote.repo.clone(),
                        );
                        let res = fetch_repo_metrics_via_gh(bin_ref, &remote);
                        if let Ok(mut map) = results_ref.lock() {
                            map.insert(key, res);
                        }
                    });
                }
            });

            if let Ok(map) = results.lock() {
                for entry in &mut entries {
                    if let Some(ref gh_ref) = entry.github {
                        let key = (
                            gh_ref.host.clone(),
                            gh_ref.owner.clone(),
                            gh_ref.repo.clone(),
                        );
                        if let Some(res) = map.get(&key) {
                            match res {
                                Ok(metrics) => {
                                    entry.data = Some(metrics.clone());
                                    entry.error = None;
                                }
                                Err(e) => {
                                    entry.error = Some(e.clone());
                                }
                            }
                        }
                    }
                }
            };
        }

        Ok(GitHubSnapshotDto {
            supported: true,
            gh_available: gh.available,
            gh_version: gh.version,
            gh_authenticated: gh.authenticated,
            gh_account: gh.account,
            gh_error: gh.error,
            repo_path: root.display().to_string(),
            repo_name: self.repo.repo_name(),
            fetched_at: now_unix_secs(),
            from_cache: false,
            total_repos,
            github_repos,
            repos: entries,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_github_remote_urls() {
        let cases = [
            (
                "https://github.com/SimiaCryptus/git-untangle.git",
                "github.com",
                "SimiaCryptus",
                "git-untangle",
            ),
            (
                "https://github.com/SimiaCryptus/git-untangle",
                "github.com",
                "SimiaCryptus",
                "git-untangle",
            ),
            (
                "https://x-access-token@github.com/octocat/hello-world.git",
                "github.com",
                "octocat",
                "hello-world",
            ),
            (
                "git@github.com:SimiaCryptus/cognotik.git",
                "github.com",
                "SimiaCryptus",
                "cognotik",
            ),
            (
                "ssh://git@github.com/SimiaCryptus/cognotik.git",
                "github.com",
                "SimiaCryptus",
                "cognotik",
            ),
            (
                "ssh://git@ssh.github.com:443/SimiaCryptus/cognotik.git",
                "github.com",
                "SimiaCryptus",
                "cognotik",
            ),
            (
                "git://github.com/octocat/Spoon-Knife.git",
                "github.com",
                "octocat",
                "Spoon-Knife",
            ),
            (
                "git@github.corp.example.com:team/service.git",
                "github.corp.example.com",
                "team",
                "service",
            ),
        ];

        for (url, expected_host, expected_owner, expected_repo) in cases {
            let parsed = parse_github_remote_url(url, "origin")
                .unwrap_or_else(|| panic!("expected GitHub URL to parse: {url}"));
            assert_eq!(parsed.host, expected_host, "host mismatch for {url}");
            assert_eq!(parsed.owner, expected_owner, "owner mismatch for {url}");
            assert_eq!(parsed.repo, expected_repo, "repo mismatch for {url}");
            assert_eq!(parsed.slug, format!("{expected_owner}/{expected_repo}"));
            assert_eq!(
                parsed.web_url,
                format!("https://{expected_host}/{expected_owner}/{expected_repo}")
            );
        }
    }

    #[test]
    fn rejects_non_github_remote_urls() {
        for url in [
            "https://gitlab.com/org/repo.git",
            "git@bitbucket.org:org/repo.git",
            "/local/path/to/repo",
            "../relative/submodule",
            "file:///tmp/repo.git",
            "",
        ] {
            assert!(
                parse_github_remote_url(url, "origin").is_none(),
                "expected non-GitHub URL to be ignored: {url}"
            );
        }
    }

    #[test]
    fn parses_gh_version_and_account() {
        assert_eq!(
            parse_gh_version("gh version 2.45.0 (2025-07-18)\nhttps://github.com/cli/cli"),
            Some("2.45.0".to_owned())
        );
        assert_eq!(
            parse_gh_auth_account(
                "github.com\n  ✓ Logged in to github.com account octocat (keyring)\n  - Active account: true"
            ),
            Some("octocat".to_owned())
        );
        assert_eq!(
            parse_gh_auth_account("✓ Logged in to github.com as alice (/home/alice/.config/gh)"),
            Some("alice".to_owned())
        );
    }

    #[test]
    fn computes_workflows_and_ci_summary() {
        let workflows_json = serde_json::json!({
            "workflows": [
                { "id": 1, "name": "CI", "path": ".github/workflows/ci.yml", "state": "active" },
                { "id": 2, "name": "Release", "path": ".github/workflows/release.yml", "state": "active" },
                { "id": 3, "name": "Unused", "path": ".github/workflows/unused.yml", "state": "active" }
            ]
        });
        let runs_json = serde_json::json!({
            "workflow_runs": [
                {
                    "id": 100,
                    "workflow_id": 1,
                    "run_number": 42,
                    "status": "completed",
                    "conclusion": "success",
                    "event": "push",
                    "head_branch": "main",
                    "head_sha": "abcdef1234567890",
                    "display_title": "Fix bug",
                    "updated_at": "2026-12-19T12:00:00Z",
                    "html_url": "https://github.com/org/repo/actions/runs/100"
                },
                {
                    "id": 99,
                    "workflow_id": 1,
                    "run_number": 41,
                    "status": "completed",
                    "conclusion": "failure"
                },
                {
                    "id": 200,
                    "workflow_id": 2,
                    "run_number": 7,
                    "status": "completed",
                    "conclusion": "failure",
                    "event": "release",
                    "head_branch": "main",
                    "head_sha": "1234567890abcdef",
                    "html_url": "https://github.com/org/repo/actions/runs/200"
                }
            ]
        });

        let wfs = parse_workflows_and_runs(
            Some(&workflows_json),
            Some(&runs_json),
            "https://github.com/org/repo",
        );
        assert_eq!(wfs.len(), 3);
        // Failing workflow sorted first
        assert_eq!(wfs[0].name, "Release");
        assert_eq!(wfs[0].conclusion.as_deref(), Some("failure"));
        // CI picks most recent run (#42 success, not #41 failure)
        assert_eq!(wfs[1].name, "CI");
        assert_eq!(wfs[1].run_number, Some(42));
        assert_eq!(wfs[1].conclusion.as_deref(), Some("success"));
        assert_eq!(wfs[1].head_sha.as_deref(), Some("abcdef1"));
        // Unused has no runs
        assert_eq!(wfs[2].name, "Unused");
        assert!(wfs[2].run_id.is_none());

        assert_eq!(compute_ci_summary(&wfs), "failing");
    }
}

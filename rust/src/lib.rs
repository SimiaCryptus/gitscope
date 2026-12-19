pub mod scope;
pub mod scope_chat;
pub mod scope_config;
pub mod scope_github;
pub mod scope_publish;
pub mod scope_watchers;

use std::ffi::OsString;

pub use commit_untangle_cli::{emit_cost_report, EXIT_OK, EXIT_PRECONDITION, EXIT_USAGE_OR_CONFIG};

pub fn entrypoint_scope<I, T>(args: I) -> i32
where
    I: IntoIterator<Item = T>,
    T: Into<OsString> + Clone,
{
    scope::entrypoint_scope(args)
}

/// Generates a troff/roff manpage (`git-scope.1`).
pub fn render_manpage_scope() -> String {
    let version = env!("CARGO_PKG_VERSION");
    format!(
        ".TH GIT-SCOPE 1 \"2026-11-28\" \"git-scope {version}\" \"Git Manual\"\n\
         .SH NAME\n\
         git-scope \\- launch the embedded GitScope visual Git workspace for the current repository\n\
         .SH SYNOPSIS\n\
         .B git scope\n\
         [\\fB-C\\fR \\fIDIR\\fR] [\\fB--host\\fR \\fIHOST\\fR] [\\fB-p\\fR \\fIPORT\\fR] [\\fB--no-open\\fR] [\\fB--assets-dir\\fR \\fIDIR\\fR] [\\fB--limit\\fR \\fIN\\fR]\n\
         .SH DESCRIPTION\n\
         \\fBgit-scope\\fR starts a local HTTP server serving the embedded GitScope visual Git workspace \
         automatically bound to the current Git repository, backed by native Git operations for fast history, \
         diff, blame, branch comparison, path filtering, MCS metadata, and code review sessions. \
         Access is protected by a single-use random OTP in the startup URL that exchanges for an HttpOnly SameSite=Strict session cookie.\n\
         .SH OPTIONS\n\
         .TP\n\\fB-C\\fR, \\fB--repo\\fR \\fIDIR\\fR\nRepository directory (defaults to current working directory).\n\
         .TP\n\\fB--host\\fR \\fIHOST\\fR\nBind address for the local HTTP server (default: \\fB127.0.0.1\\fR).\n\
         .TP\n\\fB-p\\fR, \\fB--port\\fR \\fIPORT\\fR\nPort to listen on (0 for an OS-assigned ephemeral port).\n\
         .TP\n\\fB--no-open\\fR\nDo not automatically open the browser.\n\
         .TP\n\\fB--assets-dir\\fR \\fIDIR\\fR\nServe UI assets from a directory on disk instead of the embedded bundle.\n\
         .TP\n\\fB--limit\\fR \\fIN\\fR\nInitial commit limit for history snapshots (default: 500).\n\
         .TP\n\\fB--generate-manpage\\fR\nPrint this manpage and exit.\n\
         .SH SEE ALSO\n\
         \\fBgit-untangle\\fR(1), \\fBgit-review\\fR(1), \\fBgit-mcs\\fR(1), \\fBgit-chat\\fR(1), \\fBgit\\fR(1)\n"
    )
}

fn main() {
    std::process::exit(git_scope::entrypoint_scope(std::env::args_os()));
}

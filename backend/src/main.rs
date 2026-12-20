#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Entry point for the desktop app and, from the same binary, the relay and
//! hub servers. All parsing lives in `roat_core::cli`; this file only
//! dispatches.

use roat_core::cli::{help, parse, version_line, Mode};

fn main() -> std::process::ExitCode {
    let cli = match parse(std::env::args().skip(1)) {
        Ok(cli) => cli,
        Err(e) => {
            eprintln!("roat: {e}");
            eprintln!("{}", help("roat"));
            std::process::exit(2);
        }
    };
    if cli.help {
        println!("{}", help("roat"));
        return std::process::ExitCode::SUCCESS;
    }
    if cli.version {
        println!("{}", version_line("roat", env!("CARGO_PKG_VERSION")));
        return std::process::ExitCode::SUCCESS;
    }

    match cli.mode {
        Mode::App => {
            roat_backend::run();
            std::process::ExitCode::SUCCESS
        }
        Mode::Web => {
            roat_backend::run_web(roat_backend::WebOptions {
                bind: cli
                    .bind
                    .clone()
                    .unwrap_or_else(|| "127.0.0.1:8080".to_string()),
                token: cli.token.clone(),
                open_browser: cli.open_browser,
            });
            std::process::ExitCode::SUCCESS
        }
        Mode::Node | Mode::Hub => {
            let rt = tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()
                .expect("tokio runtime");
            let node = cli.mode == Mode::Node;
            rt.block_on(async move {
                if node {
                    roat_core::modes::run_node(cli.node_options())
                        .await
                        .expect("relay serve");
                } else {
                    roat_core::modes::run_hub(cli.hub_options())
                        .await
                        .expect("hub serve");
                }
            });
            std::process::ExitCode::SUCCESS
        }
        // Headless self-update: no window, no webview, no app state; the
        // runner owns its own output and exit code.
        Mode::Update => roat_backend::run_update(roat_backend::UpdateOptions {
            check: cli.check,
            force: cli.force,
        }),
    }
}

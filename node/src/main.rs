// roat-node: relay node (`roat node`) and hub directory (`roat hub`) binary.
// GUI users: get the full app (including these modes) from TriponOSS/roat.
//
// Parsing comes from `roat_core::cli`, so this build shares the desktop app's
// command line; `app` and `web` exist there but not here.

use roat_core::cli::{help, parse, version_line, Mode};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let bare = args.is_empty();
    let cli = match parse(args.into_iter()) {
        Ok(cli) => cli,
        Err(e) => {
            eprintln!("roat: {e}");
            eprintln!("{}", help("roat"));
            std::process::exit(2);
        }
    };
    if cli.help {
        println!("{}", help("roat"));
        return;
    }
    if cli.version {
        println!("{}", version_line("roat", env!("CARGO_PKG_VERSION")));
        return;
    }
    if bare {
        eprintln!("{}", help("roat"));
        std::process::exit(2);
    }

    match cli.mode {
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
        }
        Mode::App | Mode::Web => {
            eprintln!(
                "roat: this is the relay-only build; for the desktop app install it with \
                 'scripts/install.sh client', or run the app binary."
            );
            std::process::exit(2);
        }
        // `update` replaces the desktop AppImage, which this build is not.
        Mode::Update => {
            eprintln!(
                "roat: this is the relay-only build; 'roat update' replaces the desktop \
                 AppImage. Install the app with 'scripts/install.sh client'."
            );
            std::process::exit(2);
        }
    }
}

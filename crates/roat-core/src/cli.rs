//! One command line for every roat binary.
//!
//! The desktop binary (`roat-backend`) and the slim relay (`roat`) parse the
//! same commands and flags here, so a deployment cannot drift from the app it
//! talks to. Environment reading lives here as well, which keeps `modes` and
//! both `main.rs` files plain argument-to-runner dispatch.

use std::path::PathBuf;

use crate::modes::{HubOptions, NodeOptions};

/// Defaults the hand-rolled mains used to hardcode, now in one place.
const NODE_BIND: &str = "0.0.0.0:4001";
const HUB_BIND: &str = "0.0.0.0:4002";
const NODE_DIR: &str = "roat-node-data";
const HUB_DIR: &str = "roat-hub-data";
const NODE_CAPACITY: u64 = 1000;

/// What the process should do; `App` is the default with no command.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    App,
    Web,
    Node,
    Hub,
    Update,
}

impl Default for Mode {
    fn default() -> Self {
        Mode::App
    }
}

impl Mode {
    /// The word that selects this mode on the command line.
    fn name(self) -> &'static str {
        match self {
            Mode::App => "app",
            Mode::Web => "web",
            Mode::Node => "node",
            Mode::Hub => "hub",
            Mode::Update => "update",
        }
    }
}

/// Parsed command line. Arguments win over the environment; anything unset
/// stays `None` so the caller applies its own default.
#[derive(Debug, Clone, Default)]
pub struct Cli {
    pub mode: Mode,
    pub bind: Option<String>,
    pub data_dir: Option<PathBuf>,
    pub hubs: Option<String>,
    pub node_addr: Option<String>,
    pub capacity: Option<u64>,
    pub region: Option<String>,
    pub token: Option<String>,
    pub open_browser: bool,
    /// `update`: report availability only, never download.
    pub check: bool,
    /// `update`: install even when the release does not compare as newer.
    pub force: bool,
    pub help: bool,
    pub version: bool,
}

/// Parses the arguments *after* the program name: callers pass
/// `std::env::args().skip(1)`.
pub fn parse(args: impl Iterator<Item = String>) -> Result<Cli, String> {
    let mut mode: Option<Mode> = None;
    let mut open: Option<bool> = None;
    let mut cli = Cli::default();

    let mut it = args.into_iter().peekable();
    while let Some(arg) = it.next() {
        // `--flag=value` is split here so the match below only sees `--flag`.
        let (flag, inline) = match arg.split_once('=') {
            Some((name, value)) if name.starts_with("--") => {
                (name.to_string(), Some(value.to_string()))
            }
            _ => (arg, None),
        };
        match flag.as_str() {
            "-h" | "--help" => cli.help = true,
            "-V" | "--version" => cli.version = true,
            "app" => pick_mode(&mut mode, Mode::App)?,
            "web" => pick_mode(&mut mode, Mode::Web)?,
            "node" | "--node" => pick_mode(&mut mode, Mode::Node)?,
            "hub" | "--hub" => pick_mode(&mut mode, Mode::Hub)?,
            "update" => pick_mode(&mut mode, Mode::Update)?,
            "--bind" => cli.bind = Some(value(&mut it, &flag, inline)?),
            "--data-dir" => cli.data_dir = Some(PathBuf::from(value(&mut it, &flag, inline)?)),
            "--hubs" => cli.hubs = Some(value(&mut it, &flag, inline)?),
            "--node-addr" => cli.node_addr = Some(value(&mut it, &flag, inline)?),
            "--capacity" => {
                let raw = value(&mut it, &flag, inline)?;
                cli.capacity = Some(
                    raw.parse()
                        .map_err(|_| format!("invalid --capacity: {raw}"))?,
                );
            }
            "--region" => cli.region = Some(value(&mut it, &flag, inline)?),
            "--token" => cli.token = Some(value(&mut it, &flag, inline)?),
            "--open" => open = Some(true),
            "--no-open" => open = Some(false),
            "--check" => cli.check = true,
            "--force" => cli.force = true,
            other => return Err(format!("unknown argument: {other}")),
        }
    }
    cli.mode = mode.unwrap_or_default();

    // A flag belonging to another mode is a mistake, never silently ignored.
    // `--help`/`--version` answer whatever else is on the line, so they skip
    // this. It runs before the environment, so it only sees real arguments.
    if !cli.help && !cli.version {
        let m = cli.mode;
        check_flag(
            "--bind",
            cli.bind.is_some(),
            &[Mode::Web, Mode::Node, Mode::Hub],
            m,
        )?;
        check_flag(
            "--data-dir",
            cli.data_dir.is_some(),
            &[Mode::Node, Mode::Hub],
            m,
        )?;
        check_flag("--hubs", cli.hubs.is_some(), &[Mode::Node], m)?;
        check_flag("--node-addr", cli.node_addr.is_some(), &[Mode::Node], m)?;
        check_flag("--capacity", cli.capacity.is_some(), &[Mode::Node], m)?;
        check_flag("--region", cli.region.is_some(), &[Mode::Node], m)?;
        check_flag("--token", cli.token.is_some(), &[Mode::Web], m)?;
        check_flag("--open/--no-open", open.is_some(), &[Mode::Web], m)?;
        check_flag("--check", cli.check, &[Mode::Update], m)?;
        check_flag("--force", cli.force, &[Mode::Update], m)?;
    }

    // Environment fallbacks, read only for the mode that uses them.
    cli.open_browser = open.unwrap_or(true);
    match cli.mode {
        Mode::App => {}
        Mode::Web => {
            cli.bind = cli.bind.or_else(|| env("ROAT_BIND"));
            cli.token = cli.token.or_else(|| env("ROAT_TOKEN"));
        }
        Mode::Node => {
            cli.bind = cli.bind.or_else(|| env("ROAT_BIND"));
            cli.data_dir = cli
                .data_dir
                .or_else(|| env("ROAT_NODE_DIR").map(PathBuf::from));
            cli.hubs = cli.hubs.or_else(|| env("ROAT_HUBS"));
            cli.node_addr = cli.node_addr.or_else(|| env("ROAT_NODE_ADDR"));
            cli.capacity = cli
                .capacity
                .or_else(|| env("ROAT_NODE_CAPACITY").and_then(|v| v.parse().ok()));
            cli.region = cli.region.or_else(|| env("ROAT_REGION"));
        }
        Mode::Hub => {
            cli.bind = cli.bind.or_else(|| env("ROAT_BIND"));
            cli.data_dir = cli
                .data_dir
                .or_else(|| env("ROAT_HUB_DIR").map(PathBuf::from));
        }
        // `update` reads no environment of its own: the AppImage it replaces
        // is discovered by the runner, not by the parser.
        Mode::Update => {}
    }

    Ok(cli)
}

impl Cli {
    /// Relay options, with the defaults the binaries used to hardcode.
    pub fn node_options(&self) -> NodeOptions {
        NodeOptions {
            bind: self.bind.clone().unwrap_or_else(|| NODE_BIND.to_string()),
            data_dir: self.data_dir_str(NODE_DIR),
            hubs_csv: self.hubs.clone(),
            node_addr: self.node_addr.clone(),
            capacity: self.capacity.unwrap_or(NODE_CAPACITY),
            region: self.region.clone().unwrap_or_default(),
        }
    }

    /// Hub options, with the defaults the binaries used to hardcode.
    pub fn hub_options(&self) -> HubOptions {
        HubOptions {
            bind: self.bind.clone().unwrap_or_else(|| HUB_BIND.to_string()),
            data_dir: self.data_dir_str(HUB_DIR),
        }
    }

    fn data_dir_str(&self, fallback: &str) -> String {
        self.data_dir
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|| fallback.to_string())
    }
}

/// The single help text both binaries print. The relay-only build answers the
/// same; it refuses `app`/`web` at run time instead.
pub fn help(program: &str) -> String {
    format!(
        "\
{program} <command> [options]

Commands:
  {program} app        Desktop window (default when no command is given)
  {program} web        Serve the app to a browser
  {program} node       Relay node: mailboxes for the hubs in --hubs
  {program} hub        Hub directory: registry of live relay nodes
  {program} update     Update the installed AppImage to the latest release

Options:
  --bind <addr>        Listen address (web, node, hub)
  --data-dir <path>    Data directory (node, hub)
  --hubs <addr,...>    Hubs to register with, host:4002@<fingerprint> (node)
  --node-addr <addr>   Address advertised to hubs, defaults to --bind (node)
  --capacity <n>       Mailbox capacity advertised to hubs (node)
  --region <name>      Region advertised to hubs (node)
  --token <token>      Access token required by the web server (web)
  --open / --no-open   Open the browser (web; open by default)
  --check              Report whether an update is available, without
                       downloading (update)
  --force              Install even when the release does not compare as newer
                       (update)
  -h, --help           Print this help
  -V, --version        Print the version

Environment: ROAT_BIND, ROAT_NODE_DIR, ROAT_HUB_DIR, ROAT_HUBS,
  ROAT_NODE_ADDR, ROAT_NODE_CAPACITY, ROAT_TOKEN, ROAT_REGION.
  A flag always wins over its variable, an empty variable counts as unset.

Deprecated: bare --node and --hub are aliases for the node and hub commands."
    )
}

/// `roat 0.2.0`, the line `--version` prints.
pub fn version_line(program: &str, version: &str) -> String {
    format!("{program} {version}")
}

/// Records the selected mode, refusing to guess when two different ones are
/// named.
fn pick_mode(slot: &mut Option<Mode>, mode: Mode) -> Result<(), String> {
    match slot {
        Some(prev) if *prev != mode => Err(format!(
            "conflicting modes: '{}' and '{}'",
            prev.name(),
            mode.name()
        )),
        _ => {
            *slot = Some(mode);
            Ok(())
        }
    }
}

/// Rejects a flag that belongs to a mode the command line did not select.
fn check_flag(flag: &str, given: bool, modes: &[Mode], mode: Mode) -> Result<(), String> {
    if given && !modes.contains(&mode) {
        return Err(format!("{flag} is not valid for '{}'", mode.name()));
    }
    Ok(())
}

/// The value of a flag: the `--flag=value` tail, else the next argument. A
/// token that looks like a flag is treated as a missing value, not a value.
fn value<I: Iterator<Item = String>>(
    it: &mut std::iter::Peekable<I>,
    flag: &str,
    inline: Option<String>,
) -> Result<String, String> {
    if let Some(v) = inline {
        return Ok(v);
    }
    match it.next() {
        Some(v) if !v.starts_with('-') => Ok(v),
        _ => Err(format!("missing value for {flag}")),
    }
}

/// An environment variable, empty counted as unset (a unit file that exports
/// `ROAT_HUBS=` should not make the node register anywhere).
fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

//! Headless `roat web` shell: serves the embedded UI over hand-rolled HTTP/1.1
//! and bridges the browser's IPC to the very same `#[tauri::command]` functions
//! the desktop shell registers, so the two cannot drift apart.
//!
//! No HTTP or websocket crate: requests are parsed straight off
//! `tokio::net::TcpStream` (same style as `roat_core::relay`), and the app
//! event stream is SSE, which needs no upgrade handshake.

use std::io;
use std::net::{SocketAddr, TcpListener as StdTcpListener};
use std::sync::Arc;
use std::time::Duration;

use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Listener, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::tcp::OwnedWriteHalf;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::broadcast;

// The `#[tauri::command]` functions live in the crate root and stay private to
// it; a child module reaches them anyway, which is what lets this bridge call
// the very same functions the desktop shell registers instead of copying them.
#[allow(unused_imports)]
use super::*;

/// Request head cap; bodies are capped separately.
const MAX_HEAD_BYTES: usize = 64 * 1024;
/// Body cap. A base64 attachment is ~1.37x its bytes and the core rejects
/// oversized bodies anyway, so this only turns nonsense into a 413.
const MAX_BODY_BYTES: usize = 32 * 1024 * 1024;
const EVENT_STATE_CHANGED: &str = "state-changed";
const SSE_PING: Duration = Duration::from_secs(15);
/// Marker the frontend reads to know it runs under `roat web`. Injected before
/// `</head>` so it runs ahead of the (deferred) module bundle.
const WEB_MARKER: &str = "<script>window.__ROAT_WEB__=1;</script>";

struct Ctx {
    app: AppHandle,
    /// `None` disables auth: only ever used for a loopback bind with no token.
    token: Option<String>,
    events: broadcast::Sender<String>,
}

/// Start the HTTP server on its own runtime in a background thread, leaving the
/// main thread to the Tauri event loop. `listener` arrives already bound so the
/// URL the caller prints cannot race the bind.
pub(crate) fn spawn_server(app: AppHandle, listener: StdTcpListener, token: Option<String>) {
    std::thread::spawn(move || {
        let rt = match tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
        {
            Ok(rt) => rt,
            Err(e) => {
                eprintln!("roat web: tokio runtime: {e}");
                return;
            }
        };
        rt.block_on(async move {
            let listener = match TcpListener::from_std(listener) {
                Ok(l) => l,
                Err(e) => {
                    eprintln!("roat web: listener: {e}");
                    return;
                }
            };
            if let Err(e) = serve(app, listener, token).await {
                eprintln!("roat web: server stopped: {e}");
            }
        });
    });
}

/// 32 lowercase hex chars from the OS CSPRNG. Nothing weaker is ever used: a
/// guessable token guarding a LAN bind is worse than not starting at all.
pub(crate) fn random_token() -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut bytes = [0u8; 16];
    if getrandom::fill(&mut bytes).is_err() {
        eprintln!("roat web: no OS randomness available; refusing to start");
        std::process::exit(1);
    }
    let mut out = String::with_capacity(32);
    for b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

/// Whether `bind` ("127.0.0.1:8080", "[::1]:8080", "localhost:8080", ...) stays
/// on this machine, i.e. does not expose the UI to the network.
pub(crate) fn is_loopback(bind: &str) -> bool {
    let host = if let Some(rest) = bind.strip_prefix('[') {
        rest.split(']').next().unwrap_or("")
    } else {
        bind.rsplit_once(':').map(|(h, _)| h).unwrap_or(bind)
    };
    host.eq_ignore_ascii_case("localhost")
        || host == "::1"
        || host
            .parse::<std::net::IpAddr>()
            .map(|ip| ip.is_loopback())
            .unwrap_or(false)
}

/// The URL the user should open; carries the token when one is required. The
/// token is percent-encoded: a raw `+` or `&` in the query string would reach
/// the browser's `URLSearchParams` as a space or a new parameter, so the token
/// the page reads back would not be the one the server expects.
pub(crate) fn url_for(addr: &SocketAddr, token: Option<&str>) -> String {
    match token {
        Some(t) => format!("http://{addr}/?token={}", percent_encode(t)),
        None => format!("http://{addr}/"),
    }
}

/// Hand the URL to the platform opener (same commands as `open_external`).
pub(crate) fn open_browser(url: &str) {
    let mut cmd = if cfg!(target_os = "windows") {
        let mut c = std::process::Command::new("cmd");
        c.args(["/C", "start", "", url]);
        c
    } else if cfg!(target_os = "macos") {
        let mut c = std::process::Command::new("open");
        c.arg(url);
        c
    } else {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(url);
        c
    };
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    if let Err(e) = cmd.spawn() {
        eprintln!("roat web: could not open a browser: {e}");
    }
}

async fn serve(app: AppHandle, listener: TcpListener, token: Option<String>) -> io::Result<()> {
    let (events, _) = broadcast::channel::<String>(256);
    // One serialized frame per app event, fanned out to every SSE client.
    let frame = format!(
        "data: {}\n\n",
        json!({"event": EVENT_STATE_CHANGED, "payload": Value::Null})
    );
    {
        let events = events.clone();
        let _ = app.listen_any(EVENT_STATE_CHANGED, move |_event| {
            let _ = events.send(frame.clone());
        });
    }
    let ctx = Arc::new(Ctx { app, token, events });
    loop {
        let (stream, _peer) = listener.accept().await?;
        let ctx = ctx.clone();
        tokio::spawn(async move {
            if let Err(e) = handle_conn(stream, ctx).await {
                eprintln!("[web] connection: {e}");
            }
        });
    }
}

async fn handle_conn(stream: TcpStream, ctx: Arc<Ctx>) -> io::Result<()> {
    let _ = stream.set_nodelay(true);
    let (mut rd, mut wr) = stream.into_split();

    let mut buf: Vec<u8> = Vec::with_capacity(1024);
    let head_end = loop {
        if let Some(pos) = head_end_at(&buf) {
            break pos;
        }
        if buf.len() > MAX_HEAD_BYTES {
            return Ok(());
        }
        let mut chunk = [0u8; 8192];
        let n = rd.read(&mut chunk).await?;
        if n == 0 {
            return Ok(());
        }
        buf.extend_from_slice(&chunk[..n]);
    };

    let head = String::from_utf8_lossy(&buf[..head_end]);
    let mut lines = head.split("\r\n");
    let mut req_parts = lines.next().unwrap_or_default().split(' ');
    let method = req_parts.next().unwrap_or_default();
    let target = req_parts.next().unwrap_or_default();
    let (path, query) = split_target(target);

    let mut content_length = 0usize;
    let mut cookie = "";
    let mut header_token = "";
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-length") {
            content_length = value.parse().unwrap_or(0);
        } else if name.eq_ignore_ascii_case("cookie") {
            cookie = value;
        } else if name.eq_ignore_ascii_case("x-roat-token") {
            header_token = value;
        }
    }

    if content_length > MAX_BODY_BYTES {
        return respond_json(
            &mut wr,
            413,
            json!({"ok": false, "error": "request too large"}),
        )
        .await;
    }
    let mut body = buf[head_end + 4..].to_vec();
    while body.len() < content_length {
        let mut chunk = vec![0u8; (content_length - body.len()).min(64 * 1024)];
        let n = rd.read(&mut chunk).await?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    body.truncate(content_length);

    if !authorized(&ctx, cookie, header_token, query) {
        return respond_json(&mut wr, 401, json!({"ok": false, "error": "unauthorized"})).await;
    }

    if method == "GET" && path == "/events" {
        return stream_events(wr, ctx.events.subscribe()).await;
    }
    if method == "POST" && path == "/rpc" {
        let reply = rpc(&ctx.app, &body).await;
        return respond_json(&mut wr, 200, reply).await;
    }

    // The embedded frontend assets live in the binary, so this needs no dist
    // directory at runtime. Unknown extension-less paths are client routes and
    // fall back to index.html; anything else missing is a plain 404.
    let resolver = ctx.app.asset_resolver();
    let asset_path = if path == "/" {
        "index.html"
    } else {
        path.strip_prefix('/').unwrap_or(path)
    };
    let (is_index, asset) = match resolver.get(asset_path.to_string()) {
        Some(asset) => (asset_path == "index.html", Some(asset)),
        None if !has_extension(path) => (true, resolver.get("index.html".to_string())),
        None => (false, None),
    };
    let Some(asset) = asset else {
        return respond_json(&mut wr, 404, json!({"ok": false, "error": "not found"})).await;
    };

    let mut extra: Vec<String> = Vec::new();
    let mut body = asset.bytes;
    let mut csp = asset.csp_header;
    if is_index {
        body = inject_marker(&body);
        if let Some(token) = &ctx.token {
            // Encoded for the same reason as the URL: a raw `;` or space would
            // split the header or make the cookie invalid.
            extra.push(format!(
                "Set-Cookie: roat_token={}; Path=/; HttpOnly; SameSite=Strict",
                percent_encode(token)
            ));
        }
        csp = csp.map(|csp| csp_allow_inline_script(&csp));
    }
    respond(
        &mut wr,
        200,
        &asset.mime_type,
        csp.as_deref(),
        &extra,
        &body,
    )
    .await
}

/// SSE stream for one client: every app event as one `data:` frame, plus a
/// periodic comment so idle connections and dead peers are noticed.
async fn stream_events(
    mut wr: OwnedWriteHalf,
    mut events: broadcast::Receiver<String>,
) -> io::Result<()> {
    wr.write_all(
        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n",
    )
    .await?;
    wr.flush().await?;
    let mut ping = tokio::time::interval(SSE_PING);
    loop {
        tokio::select! {
            got = events.recv() => match got {
                Ok(frame) => {
                    if wr.write_all(frame.as_bytes()).await.is_err() || wr.flush().await.is_err() {
                        return Ok(()); // client went away
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => return Ok(()),
            },
            _ = ping.tick() => {
                if wr.write_all(b": ping\n\n").await.is_err() || wr.flush().await.is_err() {
                    return Ok(());
                }
            }
        }
    }
}

async fn respond_json(wr: &mut OwnedWriteHalf, status: u16, value: Value) -> io::Result<()> {
    let body = serde_json::to_vec(&value).unwrap_or_else(|_| b"{\"ok\":false}".to_vec());
    respond(wr, status, "application/json", None, &[], &body).await
}

/// One-shot response. No CORS headers anywhere: the UI is served and called
/// from the same origin, so none are needed.
async fn respond(
    wr: &mut OwnedWriteHalf,
    status: u16,
    mime: &str,
    csp: Option<&str>,
    extra: &[String],
    body: &[u8],
) -> io::Result<()> {
    let mut head = String::with_capacity(256);
    head.push_str("HTTP/1.1 ");
    head.push_str(&status.to_string());
    head.push(' ');
    head.push_str(status_text(status));
    head.push_str("\r\nContent-Type: ");
    head.push_str(mime);
    head.push_str("\r\nContent-Length: ");
    head.push_str(&body.len().to_string());
    head.push_str("\r\nConnection: close\r\n");
    if let Some(csp) = csp {
        head.push_str("Content-Security-Policy: ");
        head.push_str(csp);
        head.push_str("\r\n");
    }
    for line in extra {
        head.push_str(line);
        head.push_str("\r\n");
    }
    head.push_str("\r\n");
    wr.write_all(head.as_bytes()).await?;
    wr.write_all(body).await?;
    wr.flush().await
}

fn status_text(status: u16) -> &'static str {
    match status {
        200 => "OK",
        401 => "Unauthorized",
        404 => "Not Found",
        413 => "Request Entity Too Large",
        _ => "OK",
    }
}

/// Token accepted from the cookie, the `X-Roat-Token` header or `?token=`.
fn authorized(ctx: &Ctx, cookie: &str, header_token: &str, query: &str) -> bool {
    let Some(expected) = ctx.token.as_deref() else {
        return true;
    };
    cookie_value(cookie, "roat_token").as_deref() == Some(expected)
        || (!header_token.is_empty() && header_token == expected)
        || query_value(query, "token").as_deref() == Some(expected)
}

/// `POST /rpc` body: `{"cmd": ..., "args": {...}}`.
async fn rpc(app: &AppHandle, body: &[u8]) -> Value {
    let request: Value = match serde_json::from_slice(body) {
        Ok(v) => v,
        Err(e) => return json!({"ok": false, "error": format!("invalid request: {e}")}),
    };
    let Some(cmd) = request.get("cmd").and_then(Value::as_str) else {
        return json!({"ok": false, "error": "invalid request: missing cmd"});
    };
    let args = request.get("args").cloned().unwrap_or(Value::Null);
    match dispatch(app, cmd, &args).await {
        Ok(value) => json!({"ok": true, "value": value}),
        Err(e) => json!({"ok": false, "error": e}),
    }
}

/// One arm per command in the desktop `generate_handler![...]` list, calling the
/// command function directly. Command `Err` strings (e.g. "core_busy",
/// "locked") travel back verbatim: the frontend matches on them.
async fn dispatch(app: &AppHandle, cmd: &str, a: &Value) -> Result<Value, String> {
    let value = match cmd {
        "get_status" => to_json(get_status(app.state::<SharedState>()).await)?,
        "get_snapshot" => to_json(get_snapshot(app.state::<SharedState>()).await)?,
        "generate_recovery_phrase" => to_json(generate_recovery_phrase().await)?,
        "create_identity" => to_json(
            create_identity(
                app.clone(),
                app.state::<SharedState>(),
                arg_str(a, "phrase")?,
                arg_str(a, "display_name")?,
            )
            .await,
        )?,
        "restore_identity" => to_json(
            restore_identity(
                app.clone(),
                app.state::<SharedState>(),
                arg_str(a, "phrase")?,
            )
            .await,
        )?,
        "unlock" => to_json(
            unlock(
                app.clone(),
                app.state::<SharedState>(),
                arg_str(a, "phrase")?,
            )
            .await,
        )?,
        "unlock_auto" => to_json(unlock_auto(app.clone(), app.state::<SharedState>()).await)?,
        "delete_device_key" => to_json(delete_device_key(app.state::<SharedState>()).await)?,
        "export_state_backup" => to_json(export_state_backup(app.state::<SharedState>()).await)?,
        "import_state_backup" => {
            to_json(import_state_backup(app.state::<SharedState>(), arg_str(a, "content")?).await)?
        }
        "set_hubs" => to_json(set_hubs(app.state::<SharedState>(), arg_str(a, "csv")?).await)?,
        "refresh_directory" => to_json(refresh_directory(app.state::<SharedState>()).await)?,
        "delete_conversation" => {
            to_json(delete_conversation(app.state::<SharedState>(), arg_str(a, "conv")?).await)?
        }
        "set_lock_pin" => to_json(
            set_lock_pin(
                app.state::<SharedState>(),
                arg_str(a, "pin")?,
                arg_opt_str(a, "current_pin")?,
            )
            .await,
        )?,
        "remove_lock_pin" => {
            to_json(remove_lock_pin(app.state::<SharedState>(), arg_str(a, "current_pin")?).await)?
        }
        "set_lock_timeout" => {
            to_json(set_lock_timeout(app.state::<SharedState>(), arg_u64(a, "sec")?).await)?
        }
        "lock_ui" => to_json(lock_ui(app.state::<SharedState>()).await)?,
        "unlock_pin" => to_json(unlock_pin(app.state::<SharedState>(), arg_str(a, "pin")?).await)?,
        "forget_account" => to_json(forget_account(app.state::<SharedState>()).await)?,
        "lock_cmd" => to_json(lock_cmd(app.state::<SharedState>()).await)?,
        "export_card" => to_json(export_card(app.state::<SharedState>()).await)?,
        "add_contact" => to_json(
            add_contact(
                app.state::<SharedState>(),
                arg_str(a, "card")?,
                arg_str(a, "name")?,
            )
            .await,
        )?,
        "send_dm" => to_json(
            send_dm(
                app.state::<SharedState>(),
                arg_str(a, "to_userid")?,
                arg_str(a, "body")?,
                arg_opt_str(a, "reply_to_id")?,
                arg_opt_str(a, "file_name")?,
                arg_opt_str(a, "file_mime")?,
                arg_opt_str(a, "file_data_b64")?,
                arg_opt_json(a, "mentions")?,
            )
            .await,
        )?,
        "send_edit" => to_json(
            send_edit(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_str(a, "target_id")?,
                arg_str(a, "body")?,
                arg_opt_json(a, "mentions")?,
            )
            .await,
        )?,
        "send_delete_msg" => to_json(
            send_delete_msg(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_str(a, "target_id")?,
            )
            .await,
        )?,
        "send_reaction" => to_json(
            send_reaction(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_str(a, "target_id")?,
                arg_str(a, "emoji")?,
            )
            .await,
        )?,
        "send_typing" => {
            to_json(send_typing(app.state::<SharedState>(), arg_str(a, "conv")?).await)?
        }
        "send_typing_stop" => {
            to_json(send_typing_stop(app.state::<SharedState>(), arg_str(a, "conv")?).await)?
        }
        "forward_msg" => to_json(
            forward_msg(
                app.state::<SharedState>(),
                arg_str(a, "src_conv")?,
                arg_str(a, "msg_id")?,
                arg_str(a, "dest_conv")?,
            )
            .await,
        )?,
        "set_pinned" => to_json(
            set_pinned(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_bool(a, "pinned")?,
            )
            .await,
        )?,
        "set_archived" => to_json(
            set_archived(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_bool(a, "archived")?,
            )
            .await,
        )?,
        "download_attachment" => to_json(
            download_attachment(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_str(a, "msg_id")?,
            )
            .await,
        )?,
        "get_attachment" => to_json(
            get_attachment(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_str(a, "msg_id")?,
                arg_u64(a, "index")? as usize,
            )
            .await,
        )?,
        "poll_now" => to_json(poll_now(app.state::<SharedState>()).await)?,
        "read_conversation" => {
            to_json(read_conversation(app.state::<SharedState>(), arg_str(a, "conv")?).await)?
        }
        "create_group" => to_json(
            create_group(
                app.state::<SharedState>(),
                arg_str(a, "name")?,
                arg_json(a, "member_userids")?,
            )
            .await,
        )?,
        "accept_group" => {
            to_json(accept_group(app.state::<SharedState>(), arg_str(a, "group_id")?).await)?
        }
        "export_invite" => to_json(
            export_invite(
                app.state::<SharedState>(),
                arg_str(a, "kind")?,
                arg_str(a, "id")?,
            )
            .await,
        )?,
        "preview_invite" => {
            to_json(preview_invite(app.state::<SharedState>(), arg_str(a, "code")?).await)?
        }
        "redeem_invite" => {
            to_json(redeem_invite(app.state::<SharedState>(), arg_str(a, "code")?).await)?
        }
        "send_group" => to_json(
            send_group(
                app.state::<SharedState>(),
                arg_str(a, "group_id")?,
                arg_str(a, "body")?,
                arg_opt_str(a, "reply_to_id")?,
                arg_opt_str(a, "file_name")?,
                arg_opt_str(a, "file_mime")?,
                arg_opt_str(a, "file_data_b64")?,
                arg_opt_json(a, "mentions")?,
            )
            .await,
        )?,
        "add_group_member" => to_json(
            add_group_member(
                app.state::<SharedState>(),
                arg_str(a, "group_id")?,
                arg_str(a, "userid")?,
            )
            .await,
        )?,
        "remove_group_member" => to_json(
            remove_group_member(
                app.state::<SharedState>(),
                arg_str(a, "group_id")?,
                arg_str(a, "userid")?,
            )
            .await,
        )?,
        "rename_group" => to_json(
            rename_group(
                app.state::<SharedState>(),
                arg_str(a, "group_id")?,
                arg_str(a, "name")?,
            )
            .await,
        )?,
        "leave_group" => {
            to_json(leave_group(app.state::<SharedState>(), arg_str(a, "group_id")?).await)?
        }
        "set_relays" => {
            to_json(set_relays(app.state::<SharedState>(), arg_str(a, "addrs_csv")?).await)?
        }
        "set_display_name" => {
            to_json(set_display_name(app.state::<SharedState>(), arg_str(a, "name")?).await)?
        }
        "set_profile_pic" => {
            to_json(set_profile_pic(app.state::<SharedState>(), arg_str(a, "pic_b64")?).await)?
        }
        "send_friend_request" => to_json(
            send_friend_request(app.state::<SharedState>(), arg_str(a, "to_userid")?).await,
        )?,
        "accept_friend_request" => {
            to_json(accept_friend_request(app.state::<SharedState>(), arg_str(a, "userid")?).await)?
        }
        "decline_friend_request" => to_json(
            decline_friend_request(app.state::<SharedState>(), arg_str(a, "userid")?).await,
        )?,
        "get_app_version" => json!(get_app_version()),
        "check_updates" => to_json(check_updates().await)?,
        "open_external" => {
            to_json(open_external(app.state::<SharedState>(), arg_str(a, "url")?).await)?
        }
        "update_now" => to_json(update_now(app.clone(), app.state::<SharedState>()).await)?,
        "create_rack" => to_json(
            create_rack(
                app.state::<SharedState>(),
                arg_str(a, "name")?,
                arg_json(a, "member_userids")?,
            )
            .await,
        )?,
        "convert_group_to_rack" => to_json(
            convert_group_to_rack(app.state::<SharedState>(), arg_str(a, "group_id")?).await,
        )?,
        "accept_rack" => {
            to_json(accept_rack(app.state::<SharedState>(), arg_str(a, "server_id")?).await)?
        }
        "rename_rack" => to_json(
            rename_rack(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "name")?,
            )
            .await,
        )?,
        "add_group_to_rack" => to_json(
            add_group_to_rack(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
            )
            .await,
        )?,
        "remove_group_from_rack" => to_json(
            remove_group_from_rack(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
            )
            .await,
        )?,
        "move_group_in_rack" => to_json(
            move_group_in_rack(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
                arg_bool(a, "up")?,
            )
            .await,
        )?,
        "add_rack_member" => to_json(
            add_rack_member(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "userid")?,
            )
            .await,
        )?,
        "remove_rack_member" => to_json(
            remove_rack_member(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "userid")?,
            )
            .await,
        )?,
        "leave_rack" => {
            to_json(leave_rack(app.state::<SharedState>(), arg_str(a, "server_id")?).await)?
        }
        "set_rack_profile" => to_json(
            set_rack_profile(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "description")?,
                arg_str(a, "pic_b64")?,
            )
            .await,
        )?,
        "set_group_category" => to_json(
            set_group_category(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
                arg_str(a, "category")?,
            )
            .await,
        )?,
        "set_default_channel" => to_json(
            set_default_channel(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
            )
            .await,
        )?,
        "delete_rack" => {
            to_json(delete_rack(app.state::<SharedState>(), arg_str(a, "server_id")?).await)?
        }
        "create_server" => to_json(
            create_server(
                app.state::<SharedState>(),
                arg_str(a, "name")?,
                arg_json(a, "member_userids")?,
            )
            .await,
        )?,
        "convert_group_to_server" => to_json(
            convert_group_to_server(app.state::<SharedState>(), arg_str(a, "group_id")?).await,
        )?,
        "accept_server" => {
            to_json(accept_server(app.state::<SharedState>(), arg_str(a, "server_id")?).await)?
        }
        "rename_server" => to_json(
            rename_server(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "name")?,
            )
            .await,
        )?,
        "add_channel_to_server" => to_json(
            add_channel_to_server(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
            )
            .await,
        )?,
        "remove_channel_from_server" => to_json(
            remove_channel_from_server(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
            )
            .await,
        )?,
        "move_channel_in_server" => to_json(
            move_channel_in_server(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
                arg_bool(a, "up")?,
            )
            .await,
        )?,
        "add_server_member" => to_json(
            add_server_member(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "userid")?,
            )
            .await,
        )?,
        "remove_server_member" => to_json(
            remove_server_member(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "userid")?,
            )
            .await,
        )?,
        "leave_server" => {
            to_json(leave_server(app.state::<SharedState>(), arg_str(a, "server_id")?).await)?
        }
        "set_server_profile" => to_json(
            set_server_profile(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "description")?,
                arg_str(a, "pic_b64")?,
            )
            .await,
        )?,
        "set_server_channel_category" => to_json(
            set_server_channel_category(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
                arg_str(a, "category")?,
            )
            .await,
        )?,
        "set_server_default_channel" => to_json(
            set_server_default_channel(
                app.state::<SharedState>(),
                arg_str(a, "server_id")?,
                arg_str(a, "group_id")?,
            )
            .await,
        )?,
        "delete_server" => {
            to_json(delete_server(app.state::<SharedState>(), arg_str(a, "server_id")?).await)?
        }
        "set_starred" => to_json(
            set_starred(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_str(a, "msg_id")?,
                arg_bool(a, "starred")?,
            )
            .await,
        )?,
        "set_muted" => to_json(
            set_muted(
                app.state::<SharedState>(),
                arg_str(a, "conv")?,
                arg_bool(a, "muted")?,
            )
            .await,
        )?,
        "get_gif_api_key" => to_json(get_gif_api_key(app.state::<SharedState>()).await)?,
        "set_gif_api_key" => {
            to_json(set_gif_api_key(app.state::<SharedState>(), arg_str(a, "key")?).await)?
        }
        "get_drafts" => to_json(get_drafts(app.state::<SharedState>()).await)?,
        "set_drafts" => {
            to_json(set_drafts(app.state::<SharedState>(), arg_json(a, "drafts")?).await)?
        }
        other => return Err(format!("unknown command: {other}")),
    };
    Ok(value)
}

fn to_json<T: Serialize>(result: Result<T, String>) -> Result<Value, String> {
    match result {
        Ok(value) => serde_json::to_value(value).map_err(|e| e.to_string()),
        Err(e) => Err(e),
    }
}

fn invalid(name: &str) -> String {
    format!("invalid arguments: {name}")
}

/// Argument lookup by camelCase first (what the UI sends: `convId`), then the
/// Rust-side snake_case name.
fn arg_key<'a>(args: &'a Value, name: &str) -> Option<&'a Value> {
    let obj = args.as_object()?;
    obj.get(&camel_case(name)).or_else(|| obj.get(name))
}

fn arg_str(args: &Value, name: &str) -> Result<String, String> {
    arg_key(args, name)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| invalid(name))
}

fn arg_u64(args: &Value, name: &str) -> Result<u64, String> {
    arg_key(args, name)
        .and_then(Value::as_u64)
        .ok_or_else(|| invalid(name))
}

fn arg_bool(args: &Value, name: &str) -> Result<bool, String> {
    arg_key(args, name)
        .and_then(Value::as_bool)
        .ok_or_else(|| invalid(name))
}

/// Optional string: absent or `null` is `None`; anything else must be a string.
fn arg_opt_str(args: &Value, name: &str) -> Result<Option<String>, String> {
    match arg_key(args, name) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v
            .as_str()
            .map(str::to_string)
            .map(Some)
            .ok_or_else(|| invalid(name)),
    }
}

/// Structured argument (array, map, ...): the target type drives deserialization.
fn arg_json<T: DeserializeOwned>(args: &Value, name: &str) -> Result<T, String> {
    let value = arg_key(args, name).ok_or_else(|| invalid(name))?;
    serde_json::from_value(value.clone()).map_err(|_| invalid(name))
}

fn arg_opt_json<T: DeserializeOwned>(args: &Value, name: &str) -> Result<Option<T>, String> {
    match arg_key(args, name) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => serde_json::from_value(v.clone())
            .map(Some)
            .map_err(|_| invalid(name)),
    }
}

fn camel_case(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut upper = false;
    for c in name.chars() {
        if c == '_' {
            upper = true;
        } else if upper {
            out.extend(c.to_uppercase());
            upper = false;
        } else {
            out.push(c);
        }
    }
    out
}

/// Insert `WEB_MARKER` ahead of `</head>` (or `</body>`, or the end, if the
/// bundle ever drops them) so it runs before the deferred app bundle.
fn inject_marker(html: &[u8]) -> Vec<u8> {
    let text = String::from_utf8_lossy(html);
    let at = text
        .find("</head>")
        .or_else(|| text.find("</body>"))
        .unwrap_or(text.len());
    let mut out = String::with_capacity(text.len() + WEB_MARKER.len());
    out.push_str(&text[..at]);
    out.push_str(WEB_MARKER);
    out.push_str(&text[at..]);
    out.into_bytes()
}

/// The injected marker is an inline script, which `script-src 'self'` blocks, so
/// allow inline scripts on the injected page only. `'unsafe-inline'` is ignored
/// while the directive also carries a nonce or hash, so those are dropped: the
/// bundle's own scripts are external files and stay covered by `'self'`.
fn csp_allow_inline_script(csp: &str) -> String {
    let mut found = false;
    let mut out: Vec<String> = Vec::new();
    for directive in csp.split("; ") {
        if directive == "script-src" || directive.starts_with("script-src ") {
            let kept: Vec<&str> = directive
                .split(' ')
                .filter(|src| !src.starts_with("'nonce-") && !src.starts_with("'sha256-"))
                .collect();
            out.push(format!("{} 'unsafe-inline'", kept.join(" ")));
            found = true;
        } else {
            out.push(directive.to_string());
        }
    }
    if found {
        out.join("; ")
    } else {
        csp.to_string()
    }
}

fn head_end_at(buf: &[u8]) -> Option<usize> {
    buf.windows(4)
        .position(|w| w[0] == b'\r' && w[1] == b'\n' && w[2] == b'\r' && w[3] == b'\n')
}

fn split_target(target: &str) -> (&str, &str) {
    match target.split_once('?') {
        Some((path, query)) => (path, query),
        None => (target, ""),
    }
}

/// The value is percent-decoded: browsers encode it (the shim uses
/// `encodeURIComponent` for the EventSource URL, which cannot set a header), so
/// comparing the raw bytes would reject any token with a non-unreserved
/// character.
fn query_value(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key).then(|| percent_decode(v))
    })
}

fn cookie_value(cookie: &str, key: &str) -> Option<String> {
    cookie.split(';').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k.trim() == key).then(|| percent_decode(v.trim()))
    })
}

/// Percent-encodes everything `encodeURIComponent` escapes, so a token survives
/// a trip through a URL or a cookie header unchanged.
fn percent_encode(value: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(value.len());
    for b in value.bytes() {
        if b.is_ascii_alphanumeric()
            || matches!(
                b,
                b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')'
            )
        {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}

/// Inverse of [`percent_encode`]. A stray `%` or a truncated escape is kept
/// verbatim rather than dropped, so a hand-written URL is never mangled.
fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_digit(bytes[i + 1]), hex_digit(bytes[i + 2])) {
                out.push(hi << 4 | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_digit(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// A path whose last segment has a dot is a file request; anything else may be
/// a client route and falls back to index.html.
fn has_extension(path: &str) -> bool {
    path.rsplit('/')
        .next()
        .map(|last| last.contains('.'))
        .unwrap_or(false)
}

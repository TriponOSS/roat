use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Mutex;

use roat_core::engine::Core;
use roat_core::hub::fetch_directory;
use roat_core::identity::{Identity, Result as CoreResult};
use roat_core::proto::{
    load_hubs_file, load_nodes, parse_hubs_csv, parse_nodes_env, save_hubs_file, DescriptorRecord,
    HubConfig, RelayNode,
};
use roat_core::state::{
    create_random_state_key, derive_seal_key_from_entropy, load_sealed_v2_device,
    load_sealed_v2_seed, load_sealed_with_key, peek_seal_mode, peek_seal_salt, peek_seal_version,
    save_sealed_v2, save_sealed_with_key,
};

mod web;

struct Inner {
    core: Option<Core>,
    /// "seed+device" (v2) or legacy "seed" (v1, migrated on unlock)
    auth_mode: Option<String>,
    state_key: Option<[u8; 32]>,
    device_key_bytes: Option<[u8; 32]>,
    hubs: Vec<HubConfig>,
    directory: Vec<DescriptorRecord>,
    /// Client-side PIN lock engaged (core stays loaded; commands blocked).
    ui_locked: bool,
    /// Last-known lock_enabled from the sealed state. The poll loop takes
    /// the core out of Inner for network sync, so status/lock decisions
    /// during that window read this cache instead of the missing core.
    session_lock_enabled: bool,
    /// Failed unlock_pin attempts since last success; drives lockout.
    pin_failed_attempts: u32,
    /// unlock_pin refused until this epoch-ms (exponential lockout).
    pin_locked_until_ms: u64,
    data_dir: PathBuf,
    config_dir: PathBuf,
    gen: u64,
}

#[derive(Clone)]
pub struct SharedState {
    inner: Arc<Mutex<Inner>>,
    /// Fires when get_snapshot has served a snapshot. spawn_poll waits on it
    /// (bounded) before its first tick, so the boot tick's network round-trips
    /// cannot straddle the UI's first paint.
    first_snapshot: Arc<tokio::sync::Notify>,
}
impl SharedState {
    /// A handle for the poll loop: same state, same first-snapshot signal.
    fn handle(&self) -> Self {
        self.clone()
    }

    fn state_path(&self, inner: &Inner) -> String {
        inner
            .data_dir
            .join("state.sealed")
            .to_string_lossy()
            .to_string()
    }

    fn device_key_path(&self, inner: &Inner) -> PathBuf {
        inner.data_dir.join("device.key")
    }

    fn parse_device_key(raw: &[u8]) -> Option<[u8; 32]> {
        if raw.len() == 32 {
            let mut k = [0u8; 32];
            k.copy_from_slice(raw);
            return Some(k);
        }
        let s = std::str::from_utf8(raw).ok()?.trim();
        let dec = xsro_rs::b64u_decode_strict(s).ok()?;
        if dec.len() == 32 {
            let mut k = [0u8; 32];
            k.copy_from_slice(&dec);
            Some(k)
        } else {
            None
        }
    }

    fn load_or_create_device_key(&self, inner: &Inner) -> Result<[u8; 32], String> {
        let path = self.device_key_path(inner);
        match std::fs::read(&path) {
            Ok(raw) => {
                // Exists but unparseable: fail, never silently rotate (that
                // would orphan the sealed state wrapped by this key).
                let k = Self::parse_device_key(&raw).ok_or("corrupt device key")?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
                }
                return Ok(k);
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("read device key: {e}")),
        }
        let mut k = [0u8; 32];
        getrandom::fill(&mut k).map_err(|e| e.to_string())?;
        if let Some(parent) = path.parent() {
            roat_core::proto::create_private_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        use std::io::Write;
        let mut f = opts.open(&path).map_err(|e| e.to_string())?;
        f.write_all(&k).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
        Ok(k)
    }

    fn read_device_key(&self, inner: &Inner) -> Result<[u8; 32], String> {
        let path = self.device_key_path(inner);
        let raw =
            std::fs::read(&path).map_err(|_| "no saved session on this device".to_string())?;
        Self::parse_device_key(&raw).ok_or_else(|| "corrupt device key".to_string())
    }

    async fn persist(&self, inner: &mut Inner) -> CoreResult<()> {
        let path = self.state_path(inner);
        let mode = inner
            .auth_mode
            .clone()
            .unwrap_or_else(|| "seed+device".to_string());
        let entropy = inner
            .core
            .as_ref()
            .ok_or("locked")?
            .identity
            .entropy
            .clone();
        if mode == "seed" {
            // Device key removed: fall back to v1 seed-only sealing.
            let salt = peek_seal_salt(&path).unwrap_or_else(|| {
                let mut s = [0u8; 16];
                getrandom::fill(&mut s).expect("getrandom");
                s.to_vec()
            });
            let key = derive_seal_key_from_entropy(&entropy, &salt)?;
            inner.state_key = Some(key);
            let core = inner.core.as_mut().ok_or("locked")?;
            core.state.identity_entropy_b64 = xsro_rs::b64u_encode(&entropy);
            return save_sealed_with_key(&path, &key, &salt, &core.state, "seed");
        }
        let state_key = inner.state_key.ok_or("locked")?;
        let device_key = inner.device_key_bytes.ok_or("locked")?;
        let core = inner.core.as_mut().ok_or("locked")?;
        core.state.identity_entropy_b64 = xsro_rs::b64u_encode(&entropy);
        save_sealed_v2(&path, &state_key, &entropy, &device_key, &core.state)
    }
}

// Snapshot serializers shared by get_snapshot (full) and get_status (light:
// everything except history). Server objects use only the current shape
// (server_id + channels); the frontend normalizes legacy payloads.
fn contacts_value(core: &Core) -> Vec<Value> {
    core.state
        .contacts
        .values()
        .map(|c| {
            let (relay_addr, relay_state) = core.peer_relay(&c.userid);
            json!({"userid": c.userid, "name": c.name, "pending": c.pending, "pic_b64": c.pic_b64, "recipient_key_id": c.recipient_key_id(), "sender_key_id": c.sender_key_id(), "relay_addr": relay_addr, "relay_state": relay_state})
        })
        .collect()
}

fn groups_value(core: &Core) -> Vec<Value> {
    core.state
        .groups
        .values()
        .map(|g| {
            json!({
                "group_id": g.descriptor.group_id,
                "name": g.descriptor.name,
                "owner_userid": g.descriptor.owner_userid,
                "revision": g.descriptor.revision,
                "accepted": g.accepted,
                "relay_state": core.any_node_state(),
                "members": g.descriptor.members.iter().map(|m| m.userid.clone()).collect::<Vec<_>>(),
                "members_detail": g.descriptor.members.iter().map(|m| json!({"userid": m.userid, "recipient_key_id": m.recipient_public.key_id(), "sender_key_id": m.signer_public.key_id(), "pic_b64": m.pic_b64})).collect::<Vec<_>>(),
            })
        })
        .collect()
}

fn servers_value(core: &Core) -> Vec<Value> {
    core.state
        .servers
        .values()
        .map(|r| {
            json!({
                "server_id": r.descriptor.server_id,
                "name": r.descriptor.name,
                "owner_userid": r.descriptor.owner_userid,
                "revision": r.descriptor.revision,
                "accepted": r.accepted,
                "members": r.descriptor.members.iter().map(|m| m.userid.clone()).collect::<Vec<_>>(),
                "members_detail": r.descriptor.members.iter().map(|m| json!({"userid": m.userid, "pic_b64": m.pic_b64})).collect::<Vec<_>>(),
                "channels": r.descriptor.groups.iter().map(|g| json!({"group_id": g.group_id, "name": g.name, "category": g.category})).collect::<Vec<_>>(),
                "pic_b64": r.descriptor.pic_b64,
                "description": r.descriptor.description,
                "default_group_id": r.descriptor.default_group_id,
                "created_ms": r.descriptor.created_ms,
            })
        })
        .collect()
}

fn friend_requests_value(core: &Core) -> Vec<Value> {
    core.state
        .friend_requests
        .iter()
        .map(|r| json!({"userid": r.userid, "name": r.name, "ts": r.ts, "pic_b64": r.card.pic_b64, "recipient_key_id": r.card.recipient_public.key_id(), "sender_key_id": r.card.signer_public.key_id()}))
        .collect()
}

/// History for the snapshot payload with every attachment's bytes dropped:
/// `FileData` keeps name/mime/size but ships `data_b64` empty, the same way an
/// absent contact picture ships as an empty `pic_b64`. The UI pulls the real
/// bytes with `get_attachment` only for the attachments it actually shows, so
/// boot never carries them. Serialization-only: stored state and the wire
/// format are untouched.
fn history_value(core: &Core) -> Value {
    let mut history = serde_json::to_value(&core.state.history).unwrap_or(Value::Null);
    if let Some(convs) = history.as_object_mut() {
        for msgs in convs.values_mut() {
            let Some(msgs) = msgs.as_array_mut() else {
                continue;
            };
            for msg in msgs {
                if let Some(data) = msg
                    .get_mut("file")
                    .and_then(Value::as_object_mut)
                    .and_then(|f| f.get_mut("data_b64"))
                {
                    *data = Value::String(String::new());
                }
            }
        }
    }
    history
}

fn snapshot(
    core: &Core,
    hubs: &[HubConfig],
    directory: &[DescriptorRecord],
    ui_locked: bool,
) -> Value {
    let contacts = contacts_value(core);
    let groups = groups_value(core);
    let servers = servers_value(core);
    json!({
        "unlocked": true,
        "has_saved": true,
        "userid": core.identity.userid,
        "recipient_key_id": core.identity.recipient.public.key_id(),
        "sender_key_id": core.identity.signer.public.key_id(),
        "display_name": core.state.display_name,
        "contacts": contacts,
        "groups": groups,
        "servers": servers,
        "history": history_value(core),
        "outbox_len": core.state.outbox.len(),
        "nodes": core.nodes.iter().map(|n| n.addr.clone()).collect::<Vec<_>>(),
        "node_status": core.node_statuses(),
        "hubs": hubs.iter().map(|h| match &h.fingerprint { Some(fp) => format!("{}@{}", h.addr, fp), None => h.addr.clone() }).collect::<Vec<_>>(),
        "discovered": directory.iter().filter_map(|r| r.descriptor.addrs.first().map(|a| json!({"addr": a, "type": r.descriptor.node_type, "capacity": r.descriptor.capacity, "region": r.descriptor.region}))).collect::<Vec<_>>(),
        "pinned": core.state.pinned,
        "archived": core.state.archived,
        "muted": core.state.muted,
        "typing": core
            .typing
            .iter()
            .filter(|(_, expiry)| **expiry > roat_core::identity::now_ms())
            .map(|(u, _)| u.clone())
            .collect::<Vec<_>>(),
        "ui_locked": ui_locked,
        "lock_enabled": core.state.lock_enabled,
        "lock_timeout_sec": core.state.lock_timeout_sec,
        "profile_pic_b64": core.state.profile_pic_b64,
        "drafts": core.state.drafts,
        "friend_requests": friend_requests_value(core),
    })
}

async fn status_value(shared: &SharedState) -> Value {
    // Light status: everything get_snapshot has EXCEPT history (the bulk).
    // Lists are included so a status fallback never blanks the chat/server UI.
    let inner = shared.inner.lock().await;
    let has_saved = inner.data_dir.join("state.sealed").exists();
    let auto_available = has_saved
        && peek_seal_version(&inner.data_dir.join("state.sealed").to_string_lossy()) == 2
        && inner.data_dir.join("device.key").exists();
    match &inner.core {
        Some(core) => json!({
            "unlocked": true,
            "has_saved": true,
            "ui_locked": inner.ui_locked,
            "lock_enabled": core.state.lock_enabled,
            "lock_timeout_sec": core.state.lock_timeout_sec,
            "auto_available": auto_available,
            "auth_mode": inner.auth_mode.clone().unwrap_or_else(|| "seed+device".to_string()),
            "userid": core.identity.userid,
            "nodes": core.nodes.iter().map(|n| n.addr.clone()).collect::<Vec<_>>(),
            "node_status": core.node_statuses(),
            "outbox_len": core.state.outbox.len(),
            "contacts": contacts_value(core),
            "groups": groups_value(core),
            "servers": servers_value(core),
            "friend_requests": friend_requests_value(core),
        }),
        None if inner.state_key.is_some() => json!({
            // Session loaded but core is out with the poll loop: still
            // unlocked (and PIN-locked if the UI lock is engaged). Lists
            // are empty here; the next successful snapshot refills them.
            "unlocked": true,
            "has_saved": true,
            "ui_locked": inner.ui_locked,
            "lock_enabled": inner.session_lock_enabled,
            "lock_timeout_sec": 0,
            "auto_available": auto_available,
            "auth_mode": inner.auth_mode.clone().unwrap_or_else(|| "seed+device".to_string()),
            "nodes": [],
            "node_status": [],
            "outbox_len": 0,
            "contacts": [],
            "groups": [],
            "servers": [],
            "friend_requests": [],
        }),
        None => json!({
            "unlocked": false,
            "has_saved": has_saved,
            "ui_locked": false,
            "lock_enabled": false,
            "lock_timeout_sec": 0,
            "auto_available": auto_available,
            "auth_mode": if has_saved {
                peek_seal_mode(&inner.data_dir.join("state.sealed").to_string_lossy())
            } else {
                "seed+device".to_string()
            },
        }),
    }
}

fn peek_seal_version_str(content: &str) -> u32 {
    let Ok(v) = serde_json::from_str::<Value>(content) else {
        return 0;
    };
    v.get("v").and_then(|x| x.as_u64()).unwrap_or(0) as u32
}

fn file_from_parts(
    name: Option<String>,
    mime: Option<String>,
    data_b64: Option<String>,
) -> Result<Option<roat_core::state::FileData>, String> {
    match (name, mime, data_b64) {
        (Some(name), mime, Some(data_b64)) => {
            // Webview FileReader yields standard (padded) base64; accept any
            // alphabet instead of the strict protocol decoder.
            let raw = roat_core::proto::b64_decode_any(&data_b64)?;
            if raw.len() > 1024 * 1024 {
                return Err("file too large (max 1 MB)".into());
            }
            Ok(Some(roat_core::state::FileData {
                name,
                mime: mime.unwrap_or_else(|| "application/octet-stream".into()),
                size: raw.len() as u64,
                data_b64,
            }))
        }
        _ => Ok(None),
    }
}

fn ensure_ui_unlocked(inner: &Inner) -> Result<(), String> {
    if inner.ui_locked {
        Err("locked".into())
    } else {
        Ok(())
    }
}

/// Error for commands that need the core while it is absent. When a session
/// is loaded (state_key set) the core is only missing because the poll loop
/// holds it for network sync: that is "core_busy" (frontend retries), never
/// a real lock. Without a session it is a genuine "locked".
fn busy_or_locked(inner: &Inner) -> String {
    if inner.state_key.is_some() {
        "core_busy".to_string()
    } else {
        "locked".to_string()
    }
}

fn check_body_len(body: &str) -> Result<(), String> {
    if body.len() > 100_000 {
        return Err("message too long".into());
    }
    Ok(())
}

fn check_display_name(name: &str) -> Result<(), String> {
    if name.chars().count() > 128 {
        return Err("display name too long".into());
    }
    Ok(())
}

fn check_member_count(members: &[String]) -> Result<(), String> {
    if members.len() > 256 {
        return Err("too many members".into());
    }
    Ok(())
}

fn hash_pin(pin: &str) -> Result<String, String> {
    use argon2::password_hash::PasswordHasher;
    let mut salt = [0u8; 16];
    getrandom::fill(&mut salt).map_err(|e| e.to_string())?;
    // argon2 0.6 takes the salt as raw bytes; the PHC string it returns carries
    // the same salt it always did, so stored PIN hashes keep verifying.
    let hash = argon2::Argon2::default()
        .hash_password_with_salt(pin.as_bytes(), &salt)
        .map_err(|e| e.to_string())?;
    Ok(hash.to_string())
}

fn verify_pin(pin: &str, phc: &str) -> bool {
    use argon2::password_hash::phc::PasswordHash;
    use argon2::password_hash::PasswordVerifier;
    let Ok(hash) = PasswordHash::new(phc) else {
        return false;
    };
    argon2::Argon2::default()
        .verify_password(pin.as_bytes(), &hash)
        .is_ok()
}

async fn refresh_directory_inner(
    core: &mut Core,
    hubs: &[HubConfig],
    config_dir: &str,
) -> Vec<DescriptorRecord> {
    if hubs.is_empty() {
        return Vec::new();
    }
    let mut discovered: Vec<String> = Vec::new();
    let mut all_records: Vec<DescriptorRecord> = Vec::new();
    // Fetch all hubs concurrently: N hubs cost one timeout, not N.
    let mut joinset = tokio::task::JoinSet::new();
    for (idx, hub) in hubs.iter().enumerate() {
        let hub = hub.clone();
        joinset.spawn(async move {
            let res =
                tokio::time::timeout(std::time::Duration::from_secs(6), fetch_directory(&hub))
                    .await;
            (idx, hub.addr, res)
        });
    }
    let mut outcomes: Vec<(usize, Option<Vec<DescriptorRecord>>)> = Vec::new();
    while let Some(joined) = joinset.join_next().await {
        if let Ok((idx, addr, res)) = joined {
            let outcome = match res {
                Ok(Ok(records)) => Some(records),
                Ok(Err(e)) => {
                    eprintln!("[hub] fetch {} failed: {}", addr, e);
                    None
                }
                Err(_) => {
                    eprintln!("[hub] fetch {} timed out", addr);
                    None
                }
            };
            outcomes.push((idx, outcome));
        }
    }
    outcomes.sort_by_key(|(idx, _)| *idx);
    for (_, outcome) in outcomes {
        if let Some(records) = outcome {
            for rec in records {
                if !all_records
                    .iter()
                    .any(|r| r.descriptor.node_id == rec.descriptor.node_id)
                {
                    all_records.push(rec.clone());
                }
                if rec.descriptor.node_type == "node" {
                    for a in rec.descriptor.addrs {
                        if !discovered.contains(&a) {
                            discovered.push(a);
                        }
                    }
                }
            }
        }
    }
    let manual_len = core.nodes.len();
    for addr in discovered {
        if !core.nodes.iter().any(|n| n.addr == addr) {
            core.nodes.push(RelayNode {
                id: addr.clone(),
                addr,
            });
        }
    }
    core.nodes[manual_len..].sort_by(|a, b| a.addr.cmp(&b.addr));
    let resolved: Vec<String> = core.nodes.iter().map(|n| n.addr.clone()).collect();
    if let Err(e) = roat_core::proto::write_atomic(
        &std::path::PathBuf::from(format!("{config_dir}/resolved-nodes.json")),
        &serde_json::to_vec(&resolved).unwrap_or_default(),
    ) {
        eprintln!("[hub] writing resolved-nodes.json failed: {e}");
    }
    all_records
}

/// Longest the boot tick may keep the core out of `Inner`. Every batch in a
/// tick (directory refresh, register, outbox retry, poll) waits on the HTTP
/// client's 30 s timeout when a relay is dead, and they run in sequence, so
/// an unbound first tick can hold the core for minutes right after launch. A
/// live relay completes the whole tick in ~1-3 s (measured), so 5 s leaves the
/// normal case alone while capping the dead one; whatever the cap cuts is
/// retried by the next tick.
const BOOT_TICK_BUDGET: std::time::Duration = std::time::Duration::from_secs(5);

/// Longest the boot tick waits for the UI's first snapshot before starting
/// anyway, so a session nothing is reading still gets polled.
const FIRST_SNAPSHOT_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

/// One tick's network work: the periodic directory refresh plus the poll.
async fn poll_tick(
    core: &mut Core,
    needs_refresh: bool,
    hubs: &[HubConfig],
    config_dir: &str,
) -> (Option<Vec<DescriptorRecord>>, usize) {
    let records = if needs_refresh {
        Some(refresh_directory_inner(core, hubs, config_dir).await)
    } else {
        None
    };
    (records, core.poll_all().await.unwrap_or(0))
}

fn spawn_poll(app: AppHandle, shared: SharedState) {
    let inner_arc = shared.inner.clone();
    let first_snapshot = shared.first_snapshot.clone();
    tauri::async_runtime::spawn(async move {
        // The loop the app itself starts with has no core yet and exits on its
        // first pass; only a just-installed session has a tick to defer.
        let (gen, has_core) = {
            let inner = inner_arc.lock().await;
            (inner.gen, inner.core.is_some())
        };
        if has_core {
            // Hold the first tick until the UI has read its first snapshot: a
            // tick takes the core out of Inner, and while it is out
            // get_snapshot answers "core_busy" and the UI reloads with
            // skeletons. Bounded, so a UI that never asks still gets polled.
            let _ = tokio::time::timeout(FIRST_SNAPSHOT_WAIT, first_snapshot.notified()).await;
        }
        let mut tick: u32 = 0;
        // Unlock installs the core and returns without waiting on the network;
        // this loop's first pass does the initial directory refresh + poll in
        // the background, then emits state-changed so the UI picks up any new
        // mail/discovered nodes.
        let mut first = true;
        loop {
            if !first {
                tokio::time::sleep(std::time::Duration::from_secs(8)).await;
            }
            // Take the core out so network IO (refresh/poll) never runs while
            // holding the Inner mutex. While the core is out, other commands
            // observe "core_busy" briefly (distinct from a real lock; see
            // get_snapshot); if the generation changed meanwhile (account
            // switched/locked), the taken core is dropped instead of being
            // put back over the newer state.
            let (mut core, needs_refresh, hubs_snap, cfg_str) = {
                let mut inner = inner_arc.lock().await;
                if inner.gen != gen || inner.core.is_none() {
                    break;
                }
                tick += 1;
                let needs_refresh = first || tick.is_multiple_of(10);
                let (hubs_snap, cfg_str) = if needs_refresh {
                    (
                        inner.hubs.clone(),
                        inner.config_dir.to_string_lossy().to_string(),
                    )
                } else {
                    (Vec::new(), String::new())
                };
                (
                    inner.core.take().expect("checked above"),
                    needs_refresh,
                    hubs_snap,
                    cfg_str,
                )
            };
            let boot = first;
            first = false;
            let mut aborted = false;
            let (directory_records, processed) = if boot {
                // Bounded first tick: on a dead or slow relay this work would
                // otherwise keep the core out of Inner for minutes, with the
                // UI painted but every command answering "core_busy".
                match tokio::time::timeout(
                    BOOT_TICK_BUDGET,
                    poll_tick(&mut core, needs_refresh, &hubs_snap, &cfg_str),
                )
                .await
                {
                    Ok(done) => done,
                    Err(_) => {
                        eprintln!(
                            "[poll] boot tick exceeded {} s (relay slow or unreachable); the next tick retries",
                            BOOT_TICK_BUDGET.as_secs()
                        );
                        // The cut leaves unknown work behind; persist the
                        // partial state below rather than risk a relay having
                        // deleted mail this process still owes to disk.
                        aborted = true;
                        (None, 0)
                    }
                }
            } else {
                poll_tick(&mut core, needs_refresh, &hubs_snap, &cfg_str).await
            };
            let processed = {
                let mut inner = inner_arc.lock().await;
                if inner.gen != gen {
                    break; // drop taken core; a newer session owns Inner now
                }
                inner.core = Some(core);
                if let Some(records) = directory_records {
                    inner.directory = records;
                }
                // Persist only when something changed: sealing runs Argon2
                // derivation unless cached, and poll ticks every few seconds.
                // An aborted boot tick persists too: it may have gotten as far
                // as acknowledging mail the relay then drops.
                if processed > 0 || aborted {
                    let shared2 = SharedState {
                        inner: inner_arc.clone(),
                        first_snapshot: first_snapshot.clone(),
                    };
                    if let Err(e) = shared2.persist(&mut inner).await {
                        eprintln!("[poll] persist failed: {e}");
                    }
                }
                processed
            };
            if processed > 0 || needs_refresh {
                let _ = app.emit("state-changed", ());
            }
        }
    });
}

#[tauri::command]
async fn get_status(state: tauri::State<'_, SharedState>) -> Result<Value, String> {
    Ok(status_value(&state).await)
}

#[tauri::command]
async fn get_snapshot(state: tauri::State<'_, SharedState>) -> Result<Value, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    match &inner.core {
        Some(core) => {
            let snap = snapshot(core, &inner.hubs, &inner.directory, inner.ui_locked);
            // The UI has its state: the poll loop may take the core now (see
            // spawn_poll). Only a served snapshot releases it, so a UI that is
            // PIN-locked or absent leaves the boot tick on its own deadline.
            state.first_snapshot.notify_one();
            Ok(snap)
        }
        // Core is briefly out of Inner while the poll loop syncs in the
        // background (a later poll tick or a boot tick past its first-snapshot
        // wait). That is not a lock: the session exists (state_key set), the
        // frontend just retries.
        None if inner.state_key.is_some() => Err("core_busy".into()),
        None => Err("locked".into()),
    }
}

#[tauri::command]
async fn generate_recovery_phrase() -> Result<String, String> {
    // Phrase only: no key derivation (ML-KEM/ML-DSA expansion is the slow
    // part and only happens once, at actual identity creation).
    Identity::generate_phrase_only().map_err(|e| e.to_string())
}

async fn init_identity(
    app: AppHandle,
    state: &SharedState,
    identity: Identity,
    display_name: String,
) -> Result<Value, String> {
    let mode = "seed+device";
    let nodes = {
        let inner = state.inner.lock().await;
        load_nodes(&inner.config_dir.to_string_lossy())
    };
    // No directory refresh/poll here: the core is installed below and
    // spawn_poll's first tick does both in the background, so identity
    // creation returns immediately instead of waiting on the network.
    let mut core = Core::new(identity, roat_core::state::AppState::default(), nodes);
    core.state.display_name = display_name;
    let session_lock_enabled = core.state.lock_enabled;
    let userid = core.identity.userid.clone();
    let device_key = {
        let inner = state.inner.lock().await;
        state.load_or_create_device_key(&inner)?
    };
    let state_key = create_random_state_key();
    {
        let mut inner = state.inner.lock().await;
        inner.core = Some(core);
        inner.auth_mode = Some(mode.to_string());
        inner.session_lock_enabled = session_lock_enabled;
        inner.directory = Vec::new();
        inner.state_key = Some(state_key);
        inner.device_key_bytes = Some(device_key);
        inner.gen += 1;
        state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    }
    spawn_poll(app, state.handle());
    Ok(json!({"userid": userid}))
}

#[tauri::command]
async fn create_identity(
    app: AppHandle,
    state: tauri::State<'_, SharedState>,
    phrase: String,
    display_name: String,
) -> Result<Value, String> {
    let identity = if phrase.trim().is_empty() {
        Identity::generate().map_err(|e| e.to_string())?.0
    } else {
        Identity::from_phrase(&phrase).map_err(|e| e.to_string())?
    };
    init_identity(app, &state, identity, display_name).await
}

#[tauri::command]
async fn restore_identity(
    app: AppHandle,
    state: tauri::State<'_, SharedState>,
    phrase: String,
) -> Result<Value, String> {
    let identity = Identity::from_phrase(&phrase).map_err(|e| e.to_string())?;
    init_identity(app, &state, identity, String::new()).await
}

#[tauri::command]
async fn unlock(
    app: AppHandle,
    state: tauri::State<'_, SharedState>,
    phrase: String,
) -> Result<Value, String> {
    let (path, config_dir, mode, version) = {
        let inner = state.inner.lock().await;
        let path = state.state_path(&inner);
        let mode = peek_seal_mode(&path);
        let version = peek_seal_version(&path);
        (path, inner.config_dir.clone(), mode, version)
    };
    if version != 2 && mode != "seed" {
        return Err(
            "This install used the old password mode. Use Restore from recovery phrase to switch to seed-only unlock."
                .into(),
        );
    }
    let identity_boot = Identity::from_phrase(&phrase).map_err(|e| e.to_string())?;
    let (state_data, state_key) = if version == 2 {
        load_sealed_v2_seed(&path, &identity_boot.entropy)
            .map_err(|_| "wrong recovery phrase".to_string())?
    } else {
        let salt = peek_seal_salt(&path).ok_or("no saved state")?;
        let key = derive_seal_key_from_entropy(&identity_boot.entropy, &salt)?;
        let (sd, _m, _s) =
            load_sealed_with_key(&path, &key).map_err(|_| "wrong recovery phrase".to_string())?;
        (sd, key)
    };
    let device_key = {
        let inner = state.inner.lock().await;
        state.load_or_create_device_key(&inner)?
    };
    let entropy =
        xsro_rs::b64u_decode_strict(&state_data.identity_entropy_b64).map_err(|e| e.to_string())?;
    let identity = Identity::from_entropy(&entropy).map_err(|e| e.to_string())?;
    let nodes = load_nodes(&config_dir.to_string_lossy());
    // Installed below without waiting on the network; spawn_poll's first
    // tick refreshes the directory and polls in the background.
    let session_lock_enabled = state_data.lock_enabled;
    let core = Core::new(identity, state_data, nodes);
    {
        let mut inner = state.inner.lock().await;
        inner.core = Some(core);
        inner.auth_mode = Some("seed+device".to_string());
        inner.session_lock_enabled = session_lock_enabled;
        inner.directory = Vec::new();
        inner.state_key = Some(state_key);
        inner.device_key_bytes = Some(device_key);
        inner.gen += 1;
        state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    }
    spawn_poll(app, state.handle());
    Ok(status_value(&state).await)
}

#[tauri::command]
async fn unlock_auto(
    app: AppHandle,
    state: tauri::State<'_, SharedState>,
) -> Result<Value, String> {
    let (path, config_dir, version) = {
        let inner = state.inner.lock().await;
        let path = state.state_path(&inner);
        let version = peek_seal_version(&path);
        (path, inner.config_dir.clone(), version)
    };
    if version != 2 {
        return Err("no saved session on this device".into());
    }
    let device_key = {
        let inner = state.inner.lock().await;
        state.read_device_key(&inner)?
    };
    let (state_data, state_key) = load_sealed_v2_device(&path, &device_key)
        .map_err(|_| "saved session could not be read; enter your recovery phrase".to_string())?;
    let entropy =
        xsro_rs::b64u_decode_strict(&state_data.identity_entropy_b64).map_err(|e| e.to_string())?;
    let identity = Identity::from_entropy(&entropy).map_err(|e| e.to_string())?;
    let nodes = load_nodes(&config_dir.to_string_lossy());
    // Installed below without waiting on the network; spawn_poll's first
    // tick refreshes the directory and polls in the background.
    let session_lock_enabled = state_data.lock_enabled;
    let core = Core::new(identity, state_data, nodes);
    {
        let mut inner = state.inner.lock().await;
        inner.core = Some(core);
        inner.auth_mode = Some("seed+device".to_string());
        inner.session_lock_enabled = session_lock_enabled;
        inner.directory = Vec::new();
        inner.state_key = Some(state_key);
        inner.device_key_bytes = Some(device_key);
        inner.gen += 1;
        state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    }
    spawn_poll(app, state.handle());
    Ok(status_value(&state).await)
}

#[tauri::command]
async fn delete_conversation(
    state: tauri::State<'_, SharedState>,
    conv: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.state.history.remove(&conv);
    if let Some(gid) = conv.strip_prefix("group:") {
        core.state.groups.remove(gid);
    } else {
        core.state.outbox.retain(|e| e.to_userid != conv);
    }
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_lock_pin(
    state: tauri::State<'_, SharedState>,
    pin: String,
    current_pin: Option<String>,
) -> Result<(), String> {
    // Minimum enforced on SET only; existing 4-5 char PINs still unlock.
    if pin.len() < 6 {
        return Err("PIN must be at least 6 characters".into());
    }
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    let hash = hash_pin(&pin)?;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    if let Some(existing) = core.state.lock_pin_hash.clone() {
        let cur = current_pin.ok_or("current PIN required")?;
        if !verify_pin(&cur, &existing) {
            return Err("current PIN is wrong".into());
        }
    }
    core.state.lock_pin_hash = Some(hash);
    core.state.lock_enabled = true;
    inner.session_lock_enabled = true;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn remove_lock_pin(
    state: tauri::State<'_, SharedState>,
    current_pin: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let existing = core.state.lock_pin_hash.clone().ok_or("no PIN set")?;
    if !verify_pin(&current_pin, &existing) {
        return Err("current PIN is wrong".into());
    }
    core.state.lock_pin_hash = None;
    core.state.lock_enabled = false;
    inner.session_lock_enabled = false;
    inner.ui_locked = false;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_lock_timeout(state: tauri::State<'_, SharedState>, sec: u64) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.state.lock_timeout_sec = sec;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn lock_ui(state: tauri::State<'_, SharedState>) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    let enabled = match &inner.core {
        Some(c) => c.state.lock_enabled,
        None => inner.session_lock_enabled && inner.state_key.is_some(),
    };
    if enabled {
        inner.ui_locked = true;
    }
    Ok(())
}

#[tauri::command]
async fn unlock_pin(state: tauri::State<'_, SharedState>, pin: String) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    let now = roat_core::identity::now_ms();
    if now < inner.pin_locked_until_ms {
        return Err("too many failed attempts; try again later".into());
    }
    let hash = match inner.core.as_ref() {
        Some(c) => c.state.lock_pin_hash.clone(),
        // Poll loop briefly holds the core; frontend retries core_busy.
        None if inner.state_key.is_some() => return Err("core_busy".into()),
        None => None,
    }
    .ok_or("no lock PIN set")?;
    if !verify_pin(&pin, &hash) {
        inner.pin_failed_attempts += 1;
        if inner.pin_failed_attempts >= 5 {
            // 30s doubling per extra failure, capped at 15min (in-memory).
            let shift = (inner.pin_failed_attempts - 5).min(10);
            let lockout = (30_000u64 << shift).min(15 * 60 * 1000);
            inner.pin_locked_until_ms = now + lockout;
        }
        return Err("wrong PIN".into());
    }
    inner.pin_failed_attempts = 0;
    inner.pin_locked_until_ms = 0;
    inner.ui_locked = false;
    Ok(())
}

#[tauri::command]
async fn forget_account(state: tauri::State<'_, SharedState>) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    let sealed_path = inner.data_dir.join("state.sealed");
    let device_path = state.device_key_path(&inner);
    inner.core = None;
    inner.state_key = None;
    inner.device_key_bytes = None;
    inner.ui_locked = false;
    inner.session_lock_enabled = false;
    inner.auth_mode = None;
    inner.gen += 1;
    let _ = std::fs::remove_file(&sealed_path);
    let _ = std::fs::remove_file(&device_path);
    Ok(())
}

#[tauri::command]
async fn delete_device_key(state: tauri::State<'_, SharedState>) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let path = state.device_key_path(&inner);
    let _ = std::fs::remove_file(&path);
    inner.device_key_bytes = None;
    inner.state_key = None;
    inner.auth_mode = Some("seed".to_string());
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn export_state_backup(state: tauri::State<'_, SharedState>) -> Result<Value, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let src = inner.data_dir.join("state.sealed");
    let bytes = std::fs::read(&src).map_err(|e| format!("no saved state: {e}"))?;
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    let dir = PathBuf::from(home).join("Downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(format!(
        "roat-backup-{}.sealed",
        roat_core::identity::now_ms()
    ));
    {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        use std::io::Write;
        let mut f = opts.open(&dest).map_err(|e| e.to_string())?;
        f.write_all(&bytes).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o600));
        }
    }
    Ok(json!({"path": dest.to_string_lossy(), "size": bytes.len()}))
}

#[tauri::command]
async fn import_state_backup(
    state: tauri::State<'_, SharedState>,
    content: String,
) -> Result<(), String> {
    if content.len() > 10 * 1024 * 1024 {
        return Err("backup file too large".into());
    }
    roat_core::state::validate_sealed_json(&content)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    // Dry-run decrypt when a session is loaded: a backup that does not open
    // with this identity's keys is rejected before anything is overwritten.
    if let Some(core) = inner.core.as_ref() {
        let version = peek_seal_version_str(&content);
        let entropy = core.identity.entropy.clone();
        let tmp_path = inner.data_dir.join("import-check.sealed");
        // Fail closed: if the dry-run check file cannot be written, abort
        // the import instead of overwriting state unverified.
        std::fs::write(&tmp_path, &content).map_err(|e| format!("backup check failed: {e}"))?;
        {
            let tmp_str = tmp_path.to_string_lossy().to_string();
            let dry = if version == 2 {
                load_sealed_v2_seed(&tmp_str, &entropy)
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            } else if let Some(salt) = peek_seal_salt(&tmp_str) {
                match derive_seal_key_from_entropy(&entropy, &salt) {
                    Ok(key) => load_sealed_with_key(&tmp_str, &key)
                        .map(|_| ())
                        .map_err(|e| e.to_string()),
                    Err(e) => Err(e),
                }
            } else {
                Err("corrupt backup: bad salt".into())
            };
            let _ = std::fs::remove_file(&tmp_path);
            dry.map_err(|_| "backup does not match this account".to_string())?;
        }
    }
    let path = inner.data_dir.join("state.sealed");
    roat_core::proto::write_atomic(&path, content.as_bytes()).map_err(|e| e.to_string())?;
    inner.core = None;
    inner.state_key = None;
    inner.device_key_bytes = None;
    inner.ui_locked = false;
    inner.session_lock_enabled = false;
    inner.auth_mode = None;
    inner.gen += 1;
    Ok(())
}

#[tauri::command]
async fn set_hubs(state: tauri::State<'_, SharedState>, csv: String) -> Result<Value, String> {
    let hubs = parse_hubs_csv(&csv);
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    let config_dir = inner.config_dir.clone();
    save_hubs_file(&config_dir.join("hubs.json").to_string_lossy(), &hubs)?;
    inner.hubs = hubs.clone();
    let cfg_str = config_dir.to_string_lossy().to_string();
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let directory_records = refresh_directory_inner(core, &hubs, &cfg_str).await;
    let n = core.nodes.len();
    inner.directory = directory_records;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"hubs": hubs.len(), "nodes": n}))
}

#[tauri::command]
async fn refresh_directory(state: tauri::State<'_, SharedState>) -> Result<Value, String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    let hubs = inner.hubs.clone();
    let cfg_str = inner.config_dir.to_string_lossy().to_string();
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let directory_records = refresh_directory_inner(core, &hubs, &cfg_str).await;
    let n = core.nodes.len();
    inner.directory = directory_records;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"nodes": n}))
}

#[tauri::command]
async fn lock_cmd(state: tauri::State<'_, SharedState>) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    inner.core = None;
    inner.ui_locked = false;
    inner.state_key = None;
    inner.device_key_bytes = None;
    inner.gen += 1;
    Ok(())
}

#[tauri::command]
async fn export_card(state: tauri::State<'_, SharedState>) -> Result<String, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    match &inner.core {
        Some(core) => Ok(core.my_card_json()),
        None => Err("locked".into()),
    }
}

#[tauri::command]
async fn add_contact(
    state: tauri::State<'_, SharedState>,
    card: String,
    name: String,
) -> Result<Value, String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let c = core.add_contact(&card, &name).map_err(|e| e.to_string())?;
    let out = json!({"userid": c.userid, "name": c.name});
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(out)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn send_dm(
    state: tauri::State<'_, SharedState>,
    to_userid: String,
    body: String,
    reply_to_id: Option<String>,
    file_name: Option<String>,
    file_mime: Option<String>,
    file_data_b64: Option<String>,
    mentions: Option<Vec<String>>,
) -> Result<Value, String> {
    check_body_len(&body)?;
    let file = file_from_parts(file_name, file_mime, file_data_b64)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let msgid = core
        .send_dm_rich(
            &to_userid,
            &body,
            reply_to_id.as_deref(),
            file,
            None,
            mentions.unwrap_or_default(),
        )
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"msgid": msgid}))
}

#[tauri::command]
async fn send_edit(
    state: tauri::State<'_, SharedState>,
    conv: String,
    target_id: String,
    body: String,
    mentions: Option<Vec<String>>,
) -> Result<(), String> {
    check_body_len(&body)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.send_edit(&conv, &target_id, &body, mentions.unwrap_or_default())
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn send_delete_msg(
    state: tauri::State<'_, SharedState>,
    conv: String,
    target_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.send_delete(&conv, &target_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn send_reaction(
    state: tauri::State<'_, SharedState>,
    conv: String,
    target_id: String,
    emoji: String,
) -> Result<(), String> {
    if emoji.chars().count() > 32 {
        return Err("reaction too long".into());
    }
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.send_reaction(&conv, &target_id, &emoji)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn send_typing(state: tauri::State<'_, SharedState>, conv: String) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let _ = core.send_typing_conv(&conv).await;
    Ok(())
}

#[tauri::command]
async fn send_typing_stop(
    state: tauri::State<'_, SharedState>,
    conv: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let _ = core.send_typing_stop_conv(&conv).await;
    Ok(())
}

#[tauri::command]
async fn forward_msg(
    state: tauri::State<'_, SharedState>,
    src_conv: String,
    msg_id: String,
    dest_conv: String,
) -> Result<Value, String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let msgid = core
        .forward_message(&src_conv, &msg_id, &dest_conv)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"msgid": msgid}))
}

#[tauri::command]
async fn set_pinned(
    state: tauri::State<'_, SharedState>,
    conv: String,
    pinned: bool,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.set_pinned(&conv, pinned);
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_archived(
    state: tauri::State<'_, SharedState>,
    conv: String,
    archived: bool,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.set_archived(&conv, archived);
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn download_attachment(
    state: tauri::State<'_, SharedState>,
    conv: String,
    msg_id: String,
) -> Result<Value, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_ref().expect("checked above");
    let msg = core.find_msg(&conv, &msg_id).ok_or("message not found")?;
    let file = msg.file.clone().ok_or("message has no attachment")?;
    let safe_name: String = file
        .name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || "._-".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    let safe_name = if safe_name.is_empty() {
        "attachment".to_string()
    } else {
        safe_name
    };
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    let dir = PathBuf::from(home).join("Downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(&safe_name);
    let raw = roat_core::proto::b64_decode_any(&file.data_b64)?;
    std::fs::write(&path, &raw).map_err(|e| e.to_string())?;
    Ok(json!({"path": path.to_string_lossy(), "size": raw.len()}))
}

/// One attachment's bytes, on demand. The snapshot ships `FileData` with an
/// empty `data_b64`; this returns the exact base64 string it used to carry,
/// addressed by conversation + message id + the attachment's index within the
/// message (0 for the single-file shape a message carries today, and the same
/// addressing a multi-file message would use). Unknown conversation, message
/// or index is a plain error, never empty data.
#[tauri::command]
async fn get_attachment(
    state: tauri::State<'_, SharedState>,
    conv: String,
    msg_id: String,
    index: usize,
) -> Result<String, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_ref().expect("checked above");
    let msgs = core
        .state
        .history
        .get(&conv)
        .ok_or_else(|| "conversation not found".to_string())?;
    let msg = msgs
        .iter()
        .find(|m| m.id == msg_id)
        .ok_or_else(|| "message not found".to_string())?;
    let file = msg
        .file
        .iter()
        .nth(index)
        .ok_or_else(|| format!("message has no attachment at index {index}"))?;
    Ok(file.data_b64.clone())
}

#[tauri::command]
async fn poll_now(state: tauri::State<'_, SharedState>) -> Result<Value, String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let n = core.poll_all().await.map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"processed": n}))
}

#[tauri::command]
async fn read_conversation(
    state: tauri::State<'_, SharedState>,
    conv: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.mark_read(&conv).await.map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn create_group(
    state: tauri::State<'_, SharedState>,
    name: String,
    member_userids: Vec<String>,
) -> Result<Value, String> {
    check_display_name(&name)?;
    check_member_count(&member_userids)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let gid = core
        .create_group(&name, &member_userids)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"group_id": gid}))
}

#[tauri::command]
async fn accept_group(
    state: tauri::State<'_, SharedState>,
    group_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.accept_group(&group_id).map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

/// Owner-side: mint a pasteable invite code for a group ("group") or
/// server ("server", legacy alias "rack") this device owns. Carries the
/// signed descriptor plus
/// this device's relay node addresses.
#[tauri::command]
async fn export_invite(
    state: tauri::State<'_, SharedState>,
    kind: String,
    id: String,
) -> Result<String, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_ref().expect("checked above");
    match kind.as_str() {
        "group" => core.make_invite_group(&id).map_err(|e| e.to_string()),
        "rack" | "server" => core.make_invite_server(&id).map_err(|e| e.to_string()),
        _ => Err("unknown invite kind".into()),
    }
}

/// Parse + fully verify a pasted invite code without mutating anything,
/// so the UI can show what will be joined before the user confirms.
#[tauri::command]
async fn preview_invite(
    state: tauri::State<'_, SharedState>,
    code: String,
) -> Result<Value, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_ref().expect("checked above");
    let preview = core.preview_invite(&code).map_err(|e| e.to_string())?;
    serde_json::to_value(&preview).map_err(|e| e.to_string())
}

/// Redeem a pasted invite: stores the group/server as a pending invite
/// and merges any carried node addresses into nodes.json (same write as
/// `set_relays`), then polls so queued mail flows immediately.
#[tauri::command]
async fn redeem_invite(
    state: tauri::State<'_, SharedState>,
    code: String,
) -> Result<Value, String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    let config_dir = inner.config_dir.clone();
    let (preview, nodes_added, all_nodes) = {
        if inner.core.is_none() {
            return Err(busy_or_locked(&inner));
        }
        let core = inner.core.as_mut().expect("checked above");
        let r = core.redeem_invite(&code).map_err(|e| e.to_string())?;
        let all = core
            .nodes
            .iter()
            .map(|n| n.addr.clone())
            .collect::<Vec<_>>();
        (r.preview, r.nodes_added, all)
    };
    if !nodes_added.is_empty() {
        let file = json!(all_nodes);
        let path = config_dir.join("nodes.json");
        let s = serde_json::to_string(&file).map_err(|e| e.to_string())?;
        roat_core::proto::write_atomic(&path, s.as_bytes()).map_err(|e| e.to_string())?;
        if let Some(core) = &mut inner.core {
            let _ = core.poll_all().await;
        }
    }
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({
        "preview": serde_json::to_value(&preview).map_err(|e| e.to_string())?,
        "nodes_added": nodes_added,
    }))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn send_group(
    state: tauri::State<'_, SharedState>,
    group_id: String,
    body: String,
    reply_to_id: Option<String>,
    file_name: Option<String>,
    file_mime: Option<String>,
    file_data_b64: Option<String>,
    mentions: Option<Vec<String>>,
) -> Result<Value, String> {
    check_body_len(&body)?;
    let file = file_from_parts(file_name, file_mime, file_data_b64)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let msgid = core
        .send_group_rich(
            &group_id,
            &body,
            reply_to_id.as_deref(),
            file,
            None,
            mentions.unwrap_or_default(),
        )
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"msgid": msgid}))
}

#[tauri::command]
async fn add_group_member(
    state: tauri::State<'_, SharedState>,
    group_id: String,
    userid: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.add_member(&group_id, &userid)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn remove_group_member(
    state: tauri::State<'_, SharedState>,
    group_id: String,
    userid: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.remove_member(&group_id, &userid)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn rename_group(
    state: tauri::State<'_, SharedState>,
    group_id: String,
    name: String,
) -> Result<(), String> {
    check_display_name(&name)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.rename_group(&group_id, &name)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn leave_group(state: tauri::State<'_, SharedState>, group_id: String) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.leave_group(&group_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_relays(
    state: tauri::State<'_, SharedState>,
    addrs_csv: String,
) -> Result<Value, String> {
    let nodes = parse_nodes_env(&addrs_csv);
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    let config_dir = inner.config_dir.clone();
    // write nodes.json as array of strings (simple format)
    let file = json!(nodes.iter().map(|n| n.addr.clone()).collect::<Vec<_>>());
    let path = config_dir.join("nodes.json");
    let s = serde_json::to_string(&file).map_err(|e| e.to_string())?;
    roat_core::proto::write_atomic(&path, s.as_bytes()).map_err(|e| e.to_string())?;
    if let Some(core) = &mut inner.core {
        core.nodes = nodes;
        let _ = core.poll_all().await;
    }
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"nodes": inner.core.as_ref().map(|c| c.nodes.len()).unwrap_or(0)}))
}

#[tauri::command]
async fn set_display_name(
    state: tauri::State<'_, SharedState>,
    name: String,
) -> Result<(), String> {
    check_display_name(&name)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.state.display_name = name;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn send_friend_request(
    state: tauri::State<'_, SharedState>,
    to_userid: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.send_friend_request(&to_userid)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn accept_friend_request(
    state: tauri::State<'_, SharedState>,
    userid: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.accept_friend_request(&userid)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn decline_friend_request(
    state: tauri::State<'_, SharedState>,
    userid: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.decline_friend_request(&userid);
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn check_updates() -> Result<Value, String> {
    let rel = roat_core::proto::fetch_latest_release().await?;
    Ok(
        json!({"tag": rel.tag, "url": rel.url, "name": rel.name, "current": env!("CARGO_PKG_VERSION")}),
    )
}

fn validate_external_url(url: &str) -> Result<(), String> {
    // Manual parse (no url crate): http/https only, non-empty host, and no
    // whitespace/control/quote/backtick characters anywhere (shell metachars
    // must never reach an opener).
    if url
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || c == '"' || c == '`' || c == '\'')
    {
        return Err("invalid url".into());
    }
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
        .ok_or("only http/https links are allowed")?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    // Strip optional userinfo and port for the emptiness check.
    let host = host.rsplit('@').next().unwrap_or(host);
    let host = host
        .trim_start_matches('[')
        .split(']')
        .next()
        .unwrap_or(host);
    let host = host.split(':').next().unwrap_or(host);
    if host.is_empty() {
        return Err("invalid url".into());
    }
    Ok(())
}

#[tauri::command]
async fn open_external(state: tauri::State<'_, SharedState>, url: String) -> Result<(), String> {
    {
        let inner = state.inner.lock().await;
        ensure_ui_unlocked(&inner)?;
    }
    validate_external_url(&url)?;
    if ![
        "https://github.com/TriponOSS/roat/",
        "https://developers.giphy.com/",
        "https://www.klippy.com/",
    ]
    .iter()
    .any(|p| url.starts_with(p))
    {
        return Err("only allowlisted https links are allowed".into());
    }
    let mut cmd = if cfg!(target_os = "windows") {
        // rundll32 with the URL as a single argv entry (no shell involved).
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &url]);
        c
    } else if cfg!(target_os = "macos") {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    } else {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: never flash a terminal
    }
    cmd.spawn().map_err(|e| e.to_string())?;
    Ok(())
}

fn parse_version(s: &str) -> (Vec<u64>, bool) {
    let s = s.trim().trim_start_matches('v');
    let (core, pre) = match s.split_once('-') {
        Some((c, p)) => (c, !p.is_empty()),
        None => (s.split('+').next().unwrap_or(s), false),
    };
    let parts: Vec<u64> = core
        .split('.')
        .map(|x| {
            let digits: String = x.chars().take_while(|c| c.is_ascii_digit()).collect();
            digits.parse().unwrap_or(0)
        })
        .collect();
    (parts, pre)
}

fn cmp_version(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let (pa, pre_a) = parse_version(a);
    let (pb, pre_b) = parse_version(b);
    for i in 0..pa.len().max(pb.len()) {
        let ord = pa
            .get(i)
            .copied()
            .unwrap_or(0)
            .cmp(&pb.get(i).copied().unwrap_or(0));
        if ord != Ordering::Equal {
            return ord;
        }
    }
    // Equal cores: a prerelease sorts BELOW the plain release (0.6.0-beta < 0.6.0).
    match (pre_a, pre_b) {
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        _ => Ordering::Equal,
    }
}

fn pick_update_asset(
    assets: &[roat_core::proto::ReleaseAsset],
) -> Result<roat_core::proto::ReleaseAsset, String> {
    let find = |suffixes: &[&str]| {
        assets.iter().find(|a| {
            let lower = a.name.to_ascii_lowercase();
            suffixes.iter().any(|s| lower.ends_with(s))
        })
    };
    #[cfg(target_os = "windows")]
    {
        if let Some(a) = find(&["setup.exe", ".exe"]) {
            return Ok(a.clone());
        }
        if let Some(a) = find(&[".msi"]) {
            return Ok(a.clone());
        }
    }
    #[cfg(target_os = "linux")]
    {
        let exe = std::env::current_exe().unwrap_or_default();
        let in_usr = exe.starts_with("/usr");
        if std::env::var_os("APPIMAGE").is_some() || !in_usr {
            if let Some(a) = find(&[".appimage"]) {
                return Ok(a.clone());
            }
        }
        if let Some(a) = find(&[".deb"]) {
            return Ok(a.clone());
        }
        if let Some(a) = find(&[".appimage"]) {
            return Ok(a.clone());
        }
        if let Some(a) = find(&[".rpm"]) {
            return Ok(a.clone());
        }
    }
    Err("no downloadable build for this platform in the latest release".into())
}

fn replace_exe_with(src: &std::path::Path, target: &std::path::Path) -> Result<(), String> {
    let dir = target.parent().ok_or("cannot locate install directory")?;
    // Same directory as the target: `rename` is atomic within a filesystem, so
    // the target is either the old file or the complete new one, never a
    // half-written copy. A failed copy or rename removes the staging file
    // instead of leaving it behind next to the target.
    let tmp = dir.join(".roat-update-tmp");
    if let Err(e) = std::fs::copy(src, &tmp) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("copy update failed: {e}"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755));
    }
    if let Err(e) = std::fs::rename(&tmp, target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("replace failed: {e}"));
    }
    Ok(())
}

/// A release asset downloaded and SHA-256 verified, ready to install.
struct UpdateDownload {
    /// Release tag, e.g. `v0.7.0`.
    tag: String,
    /// Sanitized asset file name; decides the install strategy on Windows.
    asset_name: String,
    /// The verified file, in the system temp directory.
    dest: PathBuf,
}

/// Picks this platform's asset from `rel`, requires a sha256 digest (fail
/// closed), downloads it and verifies the hash before returning.
///
/// Shared by the GUI updater and the headless `roat update` so the two cannot
/// drift on what "verified download" means.
async fn download_release_asset(
    rel: &roat_core::proto::LatestRelease,
) -> Result<UpdateDownload, String> {
    let asset = pick_update_asset(&rel.assets)?;
    // Fail closed: a sha256 digest is required and verified during download.
    // (sha2 is already a roat-core dependency, used by download_to_file.)
    let digest_hex = asset
        .digest
        .as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        .filter(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or("release asset has no sha256 digest; refusing to update")?;
    // Sanitize: only the final path component of the asset name is used.
    let safe_name = std::path::Path::new(&asset.name)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty() && n != "." && n != "..")
        .ok_or("invalid asset name")?;
    let dest = std::env::temp_dir().join(format!(
        "roat-update-{}-{}",
        rel.tag.trim_start_matches('v'),
        safe_name
    ));
    let downloaded =
        roat_core::proto::download_to_file(&asset.url, &dest, asset.size, digest_hex).await?;
    if asset.size > 0 && downloaded != asset.size {
        let _ = std::fs::remove_file(&dest);
        return Err("download size mismatch — try again".into());
    }
    Ok(UpdateDownload {
        tag: rel.tag.clone(),
        asset_name: safe_name,
        dest,
    })
}

#[allow(unreachable_code)]
fn install_update(
    app: &tauri::AppHandle,
    dest: &std::path::Path,
    asset_name: &str,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let lower = asset_name.to_ascii_lowercase();
        let mut cmd = if lower.ends_with(".msi") {
            let mut c = std::process::Command::new("msiexec");
            c.args(["/i"]).arg(dest).arg("/passive");
            c
        } else {
            let mut c = std::process::Command::new(dest);
            c.arg("/S");
            c
        };
        // No CREATE_NO_WINDOW here: NSIS /S and msiexec /passive are already
        // window-light, and hiding the console would also hide installer
        // failures (e.g. UAC declined), leaving the app to exit as if the
        // update had worked.
        cmd.spawn()
            .map_err(|e| format!("launch installer failed: {e}"))?;
        app.exit(0);
    }
    #[cfg(target_os = "linux")]
    {
        fn find_in_path(prog: &str) -> Option<std::path::PathBuf> {
            let path = std::env::var_os("PATH")?;
            std::env::split_paths(&path)
                .map(|d| d.join(prog))
                .find(|p| p.is_file())
        }
        let lower = asset_name.to_ascii_lowercase();
        if lower.ends_with(".deb") || lower.ends_with(".rpm") {
            let pkexec = find_in_path("pkexec").ok_or_else(|| {
                "pkexec not found — install the downloaded package manually, or install polkit"
                    .to_string()
            })?;
            // apt-get resolves the .deb's library dependencies; a bare
            // `dpkg -i` fails outright when one is missing. rpm -U is fine.
            let (prog, args): (&str, Vec<&str>) = if lower.ends_with(".deb") {
                if find_in_path("apt-get").is_some() {
                    ("apt-get", vec!["install", "-y"])
                } else {
                    ("dpkg", vec!["-i"])
                }
            } else {
                ("rpm", vec!["-U"])
            };
            let status = std::process::Command::new(&pkexec)
                .arg(prog)
                .args(&args)
                .arg(dest)
                .status()
                .map_err(|e| format!("install failed: {e}"))?;
            if !status.success() {
                let _ = std::fs::remove_file(dest);
                return Err(format!(
                    "install failed ({prog} exited nonzero) — try the manual download in Settings > Updates"
                ));
            }
            let _ = std::process::Command::new("roat").spawn();
        } else {
            let target = std::env::var_os("APPIMAGE")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| std::env::current_exe().unwrap_or_default());
            if target.as_os_str().is_empty() {
                return Err("cannot locate current executable".into());
            }
            replace_exe_with(dest, &target)?;
            std::process::Command::new(&target)
                .spawn()
                .map_err(|e| format!("restart failed: {e}"))?;
        }
        app.exit(0);
    }
    Err("automatic updates are not supported on this platform yet".into())
}

/// Download the latest release build for this platform, install/replace it,
/// and restart. Exits this process on success (never returns Ok in practice
/// on supported platforms).
#[tauri::command]
async fn update_now(
    app: tauri::AppHandle,
    state: tauri::State<'_, SharedState>,
) -> Result<String, String> {
    {
        let inner = state.inner.lock().await;
        ensure_ui_unlocked(&inner)?;
    }
    let rel = roat_core::proto::fetch_latest_release().await?;
    let current = env!("CARGO_PKG_VERSION");
    if cmp_version(&rel.tag, current) != std::cmp::Ordering::Greater {
        return Err("no newer version available".into());
    }
    let dl = download_release_asset(&rel).await?;
    install_update(&app, &dl.dest, &dl.asset_name)?;
    Ok(format!("updated to {}", dl.tag))
}

#[tauri::command]
async fn create_server(
    state: tauri::State<'_, SharedState>,
    name: String,
    member_userids: Vec<String>,
) -> Result<Value, String> {
    check_display_name(&name)?;
    check_member_count(&member_userids)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let rid = core
        .create_server(&name, &member_userids)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"server_id": rid}))
}

#[tauri::command]
async fn convert_group_to_server(
    state: tauri::State<'_, SharedState>,
    group_id: String,
) -> Result<Value, String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    let rid = core
        .convert_group_to_server(&group_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(json!({"server_id": rid}))
}

#[tauri::command]
async fn accept_server(
    state: tauri::State<'_, SharedState>,
    server_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.accept_server(&server_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn rename_server(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    name: String,
) -> Result<(), String> {
    check_display_name(&name)?;
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.rename_server(&server_id, &name)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn add_channel_to_server(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.add_channel_to_server(&server_id, &group_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn remove_channel_from_server(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.remove_channel_from_server(&server_id, &group_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn move_channel_in_server(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
    up: bool,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.move_channel_in_server(&server_id, &group_id, up)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn add_server_member(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    userid: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.add_server_member(&server_id, &userid)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn remove_server_member(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    userid: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.remove_server_member(&server_id, &userid)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn leave_server(
    state: tauri::State<'_, SharedState>,
    server_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.leave_server(&server_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_server_profile(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    description: String,
    pic_b64: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.set_server_profile(&server_id, &description, &pic_b64)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_server_channel_category(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
    category: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.set_server_channel_category(&server_id, &group_id, &category)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_server_default_channel(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.set_server_default_channel(&server_id, &group_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn delete_server(
    state: tauri::State<'_, SharedState>,
    server_id: String,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.delete_server(&server_id)
        .await
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Server aliases (Discord-style names).
//
// A "rack" is a server: a named container of channels (groups). The core
// crate, sealed state, wire envelopes and invite codes still say "rack"
// because renaming the serialized form would break stored servers and
// outstanding invites. These commands are the public names the UI uses;
// they delegate to the *_rack implementations above, unchanged.
// ---------------------------------------------------------------------------

#[tauri::command]
async fn set_starred(
    state: tauri::State<'_, SharedState>,
    conv: String,
    msg_id: String,
    starred: bool,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.set_starred(&conv, &msg_id, starred)
        .map_err(|e| e.to_string())?;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_muted(
    state: tauri::State<'_, SharedState>,
    conv: String,
    muted: bool,
) -> Result<(), String> {
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.set_muted(&conv, muted);
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

fn gif_key_path(inner: &Inner) -> PathBuf {
    inner.config_dir.join("gif-api.key")
}

/// GIF API key is a plain UI credential (not sealed identity material):
/// stored at config_dir/gif-api.key with 0600, no unlock requirement.
#[tauri::command]
async fn get_gif_api_key(state: tauri::State<'_, SharedState>) -> Result<String, String> {
    let inner = state.inner.lock().await;
    let path = gif_key_path(&inner);
    match std::fs::read_to_string(&path) {
        Ok(s) => Ok(s.trim().to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("read gif api key: {e}")),
    }
}

#[tauri::command]
async fn set_gif_api_key(state: tauri::State<'_, SharedState>, key: String) -> Result<(), String> {
    let inner = state.inner.lock().await;
    let path = gif_key_path(&inner);
    if key.trim().is_empty() {
        match std::fs::remove_file(&path) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(format!("remove gif api key: {e}")),
        }
    }
    if let Some(parent) = path.parent() {
        roat_core::proto::create_private_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    use std::io::Write;
    let mut f = opts.open(&path).map_err(|e| e.to_string())?;
    f.write_all(key.as_bytes()).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

#[tauri::command]
async fn get_drafts(
    state: tauri::State<'_, SharedState>,
) -> Result<std::collections::BTreeMap<String, String>, String> {
    let inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_ref().expect("checked above");
    Ok(core.state.drafts.clone())
}

#[tauri::command]
async fn set_drafts(
    state: tauri::State<'_, SharedState>,
    drafts: std::collections::BTreeMap<String, String>,
) -> Result<(), String> {
    if drafts.len() > 200 {
        return Err("too many drafts".into());
    }
    for (conv, text) in &drafts {
        if conv.len() > 512 {
            return Err("draft conversation id too long".into());
        }
        if text.chars().count() > 10_000 {
            return Err("draft too long".into());
        }
    }
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.state.drafts = drafts;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn set_profile_pic(
    state: tauri::State<'_, SharedState>,
    pic_b64: String,
) -> Result<(), String> {
    if !pic_b64.trim().is_empty() {
        let raw = roat_core::proto::b64_decode_any(&pic_b64)?;
        if raw.len() > 200 * 1024 {
            return Err("profile picture too large".into());
        }
    }
    let mut inner = state.inner.lock().await;
    ensure_ui_unlocked(&inner)?;
    if inner.core.is_none() {
        return Err(busy_or_locked(&inner));
    }
    let core = inner.core.as_mut().expect("checked above");
    core.state.profile_pic_b64 = pic_b64;
    core.broadcast_profile_update().await;
    state.persist(&mut inner).await.map_err(|e| e.to_string())?;
    Ok(())
}

/// The one app definition shared by the desktop (`run`) and headless web
/// (`run_web`) shells: same plugin, same state, same command list. Only the
/// shell around it differs, so the two cannot drift.
fn build_app(context: tauri::Context) -> tauri::Result<tauri::App> {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("roat-data"));
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| data_dir.clone());
            let _ = roat_core::proto::create_private_dir_all(&data_dir);
            let _ = roat_core::proto::create_private_dir_all(&config_dir);
            let shared = SharedState {
                first_snapshot: Arc::new(tokio::sync::Notify::new()),
                inner: Arc::new(Mutex::new(Inner {
                    core: None,
                    auth_mode: None,
                    state_key: None,
                    device_key_bytes: None,
                    ui_locked: false,
                    session_lock_enabled: false,
                    pin_failed_attempts: 0,
                    pin_locked_until_ms: 0,
                    hubs: load_hubs_file(&config_dir.join("hubs.json").to_string_lossy()),
                    directory: Vec::new(),
                    data_dir,
                    config_dir,
                    gen: 0,
                })),
            };
            app.manage(shared.clone());
            spawn_poll(app.handle().clone(), shared);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_status,
            get_snapshot,
            generate_recovery_phrase,
            create_identity,
            restore_identity,
            unlock,
            unlock_auto,
            delete_device_key,
            export_state_backup,
            import_state_backup,
            set_hubs,
            refresh_directory,
            delete_conversation,
            set_lock_pin,
            remove_lock_pin,
            set_lock_timeout,
            lock_ui,
            unlock_pin,
            forget_account,
            lock_cmd,
            export_card,
            add_contact,
            send_dm,
            send_edit,
            send_delete_msg,
            send_reaction,
            send_typing,
            send_typing_stop,
            forward_msg,
            set_pinned,
            set_archived,
            download_attachment,
            get_attachment,
            poll_now,
            read_conversation,
            create_group,
            accept_group,
            export_invite,
            preview_invite,
            redeem_invite,
            send_group,
            add_group_member,
            remove_group_member,
            rename_group,
            leave_group,
            set_relays,
            set_display_name,
            set_profile_pic,
            send_friend_request,
            accept_friend_request,
            decline_friend_request,
            get_app_version,
            check_updates,
            open_external,
            update_now,
            create_rack,
            convert_group_to_rack,
            accept_rack,
            rename_rack,
            add_group_to_rack,
            remove_group_from_rack,
            move_group_in_rack,
            add_rack_member,
            remove_rack_member,
            leave_rack,
            set_rack_profile,
            set_group_category,
            set_default_channel,
            delete_rack,
            create_server,
            convert_group_to_server,
            accept_server,
            rename_server,
            add_channel_to_server,
            remove_channel_from_server,
            move_channel_in_server,
            add_server_member,
            remove_server_member,
            leave_server,
            set_server_profile,
            set_server_channel_category,
            set_server_default_channel,
            delete_server,
            set_starred,
            set_muted,
            get_gif_api_key,
            set_gif_api_key,
            get_drafts,
            set_drafts
        ])
        .build(context)
}

pub fn run() {
    // WebKitGTK's DMA-BUF renderer paints a fully black window on some
    // Linux GPU/driver combos (notably old Intel i965): the process runs
    // and the frontend loads, but the webview surface never appears.
    // Force the non-DMA-BUF path unless the user set it explicitly;
    // correctness over a marginal GPU-blit win. Must be set before the
    // builder creates any webview.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--node") {
        return; // handled in main.rs
    }
    build_app(tauri::generate_context!())
        .expect("error while running roat")
        .run(|_, _| {});
}

/// Options for [`run_web`].
pub struct WebOptions {
    /// Address to bind, e.g. "127.0.0.1:17777".
    pub bind: String,
    /// Token the browser must present. Generated when `bind` is not loopback
    /// and this is `None`: the UI is never served to the network unguarded.
    pub token: Option<String>,
    /// Open the served URL in the default browser once it is up.
    pub open_browser: bool,
}

/// Headless shell: same app, but the UI is reached over HTTP instead of a
/// native window, and the browser's IPC is bridged to the same commands.
pub fn run_web(o: WebOptions) {
    let token = match o.token {
        Some(token) => Some(token),
        None if web::is_loopback(&o.bind) => None,
        None => {
            eprintln!(
                "roat web: warning: {} is not loopback; requiring a token",
                o.bind
            );
            Some(web::random_token())
        }
    };
    let listener = match std::net::TcpListener::bind(&o.bind) {
        Ok(listener) => listener,
        Err(e) => {
            eprintln!("roat web: cannot bind {}: {e}", o.bind);
            std::process::exit(1);
        }
    };
    let _ = listener.set_nonblocking(true);
    let addr = match listener.local_addr() {
        Ok(addr) => addr,
        Err(e) => {
            eprintln!("roat web: cannot resolve {}: {e}", o.bind);
            std::process::exit(1);
        }
    };
    // Headless: the UI is served over HTTP, so no native window is created.
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app = match build_app(context) {
        Ok(app) => app,
        Err(e) => {
            eprintln!("roat web: app setup failed: {e}");
            std::process::exit(1);
        }
    };
    web::spawn_server(app.handle().clone(), listener, token.clone());
    let url = web::url_for(&addr, token.as_deref());
    println!("roat web: serving {url}");
    if o.open_browser {
        web::open_browser(&url);
    }
    app.run(|_, _| {});
}

/// Options for [`run_update`].
pub struct UpdateOptions {
    /// Report whether a newer release exists, but never download or install.
    pub check: bool,
    /// Install even when the release does not compare as newer.
    pub force: bool,
}

/// The AppImage `roat update` should replace, or why none was found.
///
/// The target is chosen deliberately instead of falling back to
/// `current_exe()`: running from a checkout (`target/debug/roat-backend`) or
/// from a `.deb` install, that would overwrite a build artefact or a
/// package-managed binary with the release AppImage. When nothing on the
/// search path is an AppImage the update is refused and the user is pointed at
/// the installer.
fn update_target() -> Result<PathBuf, String> {
    // Type-1/2 AppImage magic is an ELF whose byte 8 begins `AI`.
    fn is_appimage(path: &std::path::Path) -> bool {
        use std::io::Read;
        let mut head = [0u8; 11];
        let read = match std::fs::File::open(path) {
            Ok(mut f) => f.read_exact(&mut head).is_ok(),
            Err(_) => false,
        };
        read && &head[..4] == b"\x7fELF" && &head[8..10] == b"AI" && matches!(head[10], 1 | 2)
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    for var in ["APPIMAGE", "ROAT_APPIMAGE"] {
        if let Some(v) = std::env::var_os(var).filter(|v| !v.is_empty()) {
            candidates.push(PathBuf::from(v));
        }
    }
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        candidates.push(home.join(".local/share/roat/roat.AppImage"));
        candidates.push(home.join("Applications/roat.AppImage"));
        candidates.push(home.join(".local/bin/roat.AppImage"));
    }
    candidates
        .into_iter()
        .find(|c| is_appimage(c))
        .ok_or_else(|| {
            "no installed roat AppImage found (looked at $APPIMAGE, $ROAT_APPIMAGE, \
             ~/.local/share/roat, ~/Applications, ~/.local/bin); re-run scripts/install.sh \
             to (re)install one"
                .to_string()
        })
}

/// Headless `roat update`: no window, no webview, no app state. Prints what it
/// found and did, and returns the process exit code for the caller to
/// propagate. `0` covers both "already up to date" and "updated"; every error
/// returns a non-zero code with the reason on stderr.
pub fn run_update(o: UpdateOptions) -> std::process::ExitCode {
    let current = env!("CARGO_PKG_VERSION");
    let rt = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(rt) => rt,
        Err(e) => {
            eprintln!("roat update: cannot start network runtime: {e}");
            return std::process::ExitCode::FAILURE;
        }
    };
    match rt.block_on(update_flow(current, &o)) {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("roat update: {e}");
            std::process::ExitCode::FAILURE
        }
    }
}

async fn update_flow(current: &str, o: &UpdateOptions) -> Result<(), String> {
    println!("roat update: current version {current}");
    let rel = roat_core::proto::fetch_latest_release().await?;
    let newer = cmp_version(&rel.tag, current) == std::cmp::Ordering::Greater;
    println!("roat update: latest release {}", rel.tag);

    if o.check {
        if newer {
            println!("roat update: update available: {current} -> {}", rel.tag);
        } else {
            println!("roat update: already up to date ({current} is the latest)");
        }
        return Ok(());
    }
    if !newer && !o.force {
        println!("roat update: already up to date ({current} is the latest)");
        return Ok(());
    }
    if !newer {
        println!(
            "roat update: --force: installing {} over {current}",
            rel.tag
        );
    }
    // Resolve the target before the ~90 MB download: an unknown target is a
    // usage error, not something to discover after the bytes have arrived.
    let target = update_target()?;
    let dl = download_release_asset(&rel).await?;
    let replaced = replace_exe_with(&dl.dest, &target);
    let _ = std::fs::remove_file(&dl.dest);
    replaced?;
    println!("roat update: updated {} to {}", target.display(), dl.tag);
    Ok(())
}

// Legacy *_rack command aliases: the *_server commands above are the
// real impls; these keep pre-rename frontends working.

#[tauri::command]
async fn create_rack(
    state: tauri::State<'_, SharedState>,
    name: String,
    member_userids: Vec<String>,
) -> Result<Value, String> {
    create_server(state, name, member_userids).await
}

#[tauri::command]
async fn convert_group_to_rack(
    state: tauri::State<'_, SharedState>,
    group_id: String,
) -> Result<Value, String> {
    convert_group_to_server(state, group_id).await
}

#[tauri::command]
async fn accept_rack(
    state: tauri::State<'_, SharedState>,
    server_id: String,
) -> Result<(), String> {
    accept_server(state, server_id).await
}

#[tauri::command]
async fn rename_rack(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    name: String,
) -> Result<(), String> {
    rename_server(state, server_id, name).await
}

#[tauri::command]
async fn add_group_to_rack(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
) -> Result<(), String> {
    add_channel_to_server(state, server_id, group_id).await
}

#[tauri::command]
async fn remove_group_from_rack(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
) -> Result<(), String> {
    remove_channel_from_server(state, server_id, group_id).await
}

#[tauri::command]
async fn move_group_in_rack(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
    up: bool,
) -> Result<(), String> {
    move_channel_in_server(state, server_id, group_id, up).await
}

#[tauri::command]
async fn add_rack_member(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    userid: String,
) -> Result<(), String> {
    add_server_member(state, server_id, userid).await
}

#[tauri::command]
async fn remove_rack_member(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    userid: String,
) -> Result<(), String> {
    remove_server_member(state, server_id, userid).await
}

#[tauri::command]
async fn leave_rack(state: tauri::State<'_, SharedState>, server_id: String) -> Result<(), String> {
    leave_server(state, server_id).await
}

#[tauri::command]
async fn set_rack_profile(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    description: String,
    pic_b64: String,
) -> Result<(), String> {
    set_server_profile(state, server_id, description, pic_b64).await
}

#[tauri::command]
async fn delete_rack(
    state: tauri::State<'_, SharedState>,
    server_id: String,
) -> Result<(), String> {
    delete_server(state, server_id).await
}

#[tauri::command]
async fn set_group_category(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
    category: String,
) -> Result<(), String> {
    set_server_channel_category(state, server_id, group_id, category).await
}

#[tauri::command]
async fn set_default_channel(
    state: tauri::State<'_, SharedState>,
    server_id: String,
    group_id: String,
) -> Result<(), String> {
    set_server_default_channel(state, server_id, group_id).await
}

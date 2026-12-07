use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use xsro_rs::EnvelopeV3;

pub const MAX_FRAME: usize = 2 * 1024 * 1024;
pub const MAX_ENVELOPE_JSON: usize = 1536 * 1024;

/// Decode base64 accepting both standard (`+/`, padded) and base64url
/// (no-pad) alphabets and optional whitespace / data-URL prefix. Used for
/// file payloads that originate in the webview (FileReader produces
/// standard base64), where the strict protocol decoder would reject `+`,
/// `/` and `=` padding.
pub fn b64_decode_any(s: &str) -> Result<Vec<u8>, String> {
    let mut t = s.trim();
    if let Some(rest) = t.strip_prefix("data:") {
        if let Some(idx) = rest.find(',') {
            t = &rest[idx + 1..];
        }
    }
    let cleaned: String = t
        .bytes()
        .filter(|b| !b.is_ascii_whitespace() && *b != b'=')
        .map(|b| match b {
            b'+' => '-',
            b'/' => '_',
            other => other as char,
        })
        .collect();
    xsro_rs::b64u_decode_strict(&cleaned).map_err(|e| e.to_string())
}

#[derive(Clone, Serialize, Deserialize)]
pub struct RelayNode {
    pub id: String,
    pub addr: String, // host:port
}

pub fn parse_nodes_env(s: &str) -> Vec<RelayNode> {
    s.split(',')
        .map(|a| a.trim())
        .filter(|a| !a.is_empty())
        .enumerate()
        .map(|(i, a)| RelayNode { id: format!("node-{i}"), addr: a.to_string() })
        .collect()
}

pub fn load_nodes_file(path: &str) -> Vec<RelayNode> {
    let Ok(raw) = std::fs::read(path) else { return Vec::new() };
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) else { return Vec::new() };
    let Some(arr) = v.as_array() else { return Vec::new() };
    arr.iter()
        .filter_map(|e| {
            if let Some(s) = e.as_str() {
                Some(RelayNode { id: s.to_string(), addr: s.to_string() })
            } else if let Some(o) = e.as_object() {
                let addr = o.get("addr")?.as_str()?.to_string();
                let id = o.get("id").and_then(|x| x.as_str()).unwrap_or(&addr).to_string();
                Some(RelayNode { id, addr })
            } else {
                None
            }
        })
        .collect()
}

pub fn load_nodes(config_dir: &str) -> Vec<RelayNode> {
    if let Ok(env) = std::env::var("ROAT_NODES") {
        let nodes = parse_nodes_env(&env);
        if !nodes.is_empty() {
            return nodes;
        }
    }
    let manual = load_nodes_file(&format!("{config_dir}/nodes.json"));
    if !manual.is_empty() {
        return manual;
    }
    load_nodes_file(&format!("{config_dir}/resolved-nodes.json"))
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ClientReq {
    Register {
        token: String,
        signer_ed_b64: String,
        ts: u64,
        sig_b64: String,
    },
    Deposit {
        token: String,
        recipient_signer_ed_b64: String,
        envelope: EnvelopeV3,
    },
    Poll {
        token: String,
        ts: u64,
        sig_b64: String,
    },
    Delete {
        token: String,
        ids: Vec<String>,
        ts: u64,
        sig_b64: String,
    },
}

#[derive(Clone, Serialize, Deserialize)]
pub struct StoredMsg {
    pub id: String,
    pub envelope: EnvelopeV3,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RelayResp {
    OkRegister,
    OkDeposit { id: String },
    OkPoll { messages: Vec<StoredMsg> },
    OkDelete { deleted: usize },
    Err { error: String },
}

pub async fn write_frame_bytes<W: tokio::io::AsyncWrite + Unpin>(
    w: &mut W,
    bytes: &[u8],
) -> std::io::Result<()> {
    if bytes.len() > MAX_FRAME {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "frame too large"));
    }
    // One write for length+payload instead of two (avoids extra syscalls and
    // Nagle-delayed second segments on the small poll/register frames).
    let mut buf = Vec::with_capacity(4 + bytes.len());
    buf.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
    buf.extend_from_slice(bytes);
    w.write_all(&buf).await?;
    w.flush().await
}

pub async fn write_frame<W: tokio::io::AsyncWrite + Unpin>(
    w: &mut W,
    value: &serde_json::Value,
) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(value).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    write_frame_bytes(w, &bytes).await
}

pub async fn read_frame_bytes<R: tokio::io::AsyncRead + Unpin>(
    r: &mut R,
) -> std::io::Result<Option<Vec<u8>>> {
    let mut len_buf = [0u8; 4];
    match r.read_exact(&mut len_buf).await {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let len = u32::from_be_bytes(len_buf) as usize;
    if len > MAX_FRAME {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "frame too large"));
    }
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf).await?;
    Ok(Some(buf))
}

pub async fn read_frame<R: tokio::io::AsyncRead + Unpin>(
    r: &mut R,
) -> std::io::Result<Option<serde_json::Value>> {
    match read_frame_bytes(r).await? {
        Some(buf) => Ok(Some(serde_json::from_slice(&buf).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?)),
        None => Ok(None),
    }
}

pub type BoxResult<T> = Result<T, String>;

/// Relay endpoint URL for an http(s) node address: a bare origin
/// (`https://host.workers.dev`) gets the `/relay` path appended; an address
/// that already carries a path is used as-is.
pub fn http_relay_url(node_addr: &str) -> String {
    let trimmed = node_addr.trim_end_matches('/');
    let after_scheme = trimmed.split_once("://").map(|(_, rest)| rest).unwrap_or(trimmed);
    if after_scheme.contains('/') {
        trimmed.to_string()
    } else {
        format!("{trimmed}/relay")
    }
}

fn http_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            // Cloudflare edge answers some library-default UAs with error 1010
            // before the request reaches the Worker (seen with python-urllib).
            .user_agent(concat!("roat/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("reqwest client")
    })
}

/// Latest GitHub release of the public roat repo (for Settings > Updates).
#[derive(Clone, Debug)]
pub struct LatestRelease {
    pub tag: String,
    pub url: String,
    pub name: String,
    pub assets: Vec<ReleaseAsset>,
}

#[derive(Clone, Debug)]
pub struct ReleaseAsset {
    pub name: String,
    pub url: String,
    pub size: u64,
}

pub async fn fetch_latest_release() -> BoxResult<LatestRelease> {
    let resp = http_client()
        .get("https://api.github.com/repos/TriponOSS/roat/releases/latest")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("connect github.com: {e}"))?;
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("connect github.com: {e}"))?;
    let v: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    let tag = v
        .get("tag_name")
        .and_then(|x| x.as_str())
        .ok_or_else(|| "no tag_name in GitHub release response".to_string())?
        .to_string();
    Ok(LatestRelease {
        url: v
            .get("html_url")
            .and_then(|x| x.as_str())
            .unwrap_or_default()
            .to_string(),
        name: v
            .get("name")
            .and_then(|x| x.as_str())
            .unwrap_or(&tag)
            .to_string(),
        assets: v
            .get("assets")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| {
                        Some(ReleaseAsset {
                            name: a.get("name")?.as_str()?.to_string(),
                            url: a.get("browser_download_url")?.as_str()?.to_string(),
                            size: a.get("size").and_then(|s| s.as_u64()).unwrap_or(0),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default(),
        tag,
    })
}

/// Separate client for release-asset downloads: the shared 30s total
/// timeout would abort an ~90 MB download on a slow link mid-body
/// ("error decoding response body"). Downloads get 10 minutes instead.
fn download_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .timeout(std::time::Duration::from_secs(600))
            .user_agent(concat!("roat/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("reqwest download client")
    })
}

/// Stream a release asset to `dest` (used by the in-app updater), retrying
/// a few times on transient mid-body failures. Returns bytes written.
pub async fn download_to_file(url: &str, dest: &std::path::Path) -> BoxResult<u64> {
    use tokio::io::AsyncWriteExt;
    let mut last_err = String::new();
    for _attempt in 0..3 {
        let attempt = async {
            let mut resp = download_client()
                .get(url)
                .send()
                .await
                .map_err(|e| format!("connect {url}: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("download failed: HTTP {}", resp.status()));
            }
            let mut file = tokio::fs::File::create(dest)
                .await
                .map_err(|e| format!("create {}: {e}", dest.display()))?;
            let mut total: u64 = 0;
            while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
                total += chunk.len() as u64;
                file.write_all(&chunk).await.map_err(|e| e.to_string())?;
            }
            file.flush().await.map_err(|e| e.to_string())?;
            Ok::<u64, String>(total)
        };
        match attempt.await {
            Ok(n) => return Ok(n),
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

/// Same ClientReq/RelayResp JSON as the TCP path, over HTTP(S). The Worker
/// answers relay errors as `{"kind":"err",...}` JSON (HTTP 200), so the body
/// is parsed as a RelayResp regardless of status; the 2 MiB frame cap is
/// enforced on the response bytes, mirroring read_frame.
pub async fn send_req_http(node_addr: &str, req: &ClientReq) -> BoxResult<RelayResp> {
    let url = http_relay_url(node_addr);
    let resp = http_client()
        .post(&url)
        .json(req)
        .send()
        .await
        .map_err(|e| format!("connect {node_addr}: {e}"))?;
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("connect {node_addr}: {e}"))?;
    if bytes.len() > MAX_FRAME {
        return Err("frame too large".to_string());
    }
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

pub async fn send_req(node_addr: &str, req: &ClientReq) -> BoxResult<RelayResp> {
    // Worker nodes (Cloudflare et al.) cannot accept raw TCP — they are
    // addressed by URL and speak the same JSON over HTTP(S) instead.
    if node_addr.starts_with("http://") || node_addr.starts_with("https://") {
        return send_req_http(node_addr, req).await;
    }
    let mut stream = TcpStream::connect(node_addr)
        .await
        .map_err(|e| format!("connect {node_addr}: {e}"))?;
    let _ = stream.set_nodelay(true);
    // Serialize the request once and parse the response directly (no
    // intermediate serde_json::Value round-trips on either side).
    let bytes = serde_json::to_vec(req).map_err(|e| e.to_string())?;
    write_frame_bytes(&mut stream, &bytes).await.map_err(|e| e.to_string())?;
    let resp_bytes = read_frame_bytes(&mut stream)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "relay closed connection".to_string())?;
    serde_json::from_slice(&resp_bytes).map_err(|e| e.to_string())
}

pub fn register_sig_msg(token: &str, ts: u64) -> String {
    format!("roat/v1/register/{token}/{ts}")
}
pub fn poll_sig_msg(token: &str, ts: u64) -> String {
    format!("roat/v1/poll/{token}/{ts}")
}
pub fn delete_sig_msg(token: &str, ids: &[String], ts: u64) -> String {
    format!("roat/v1/delete/{token}/{}/{}", ids.join(","), ts)
}

// ---- Hub directory protocol (Network v2) ----

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct NodeDescriptor {
    pub node_id: String,
    pub signer_pub_b64: String,
    pub addrs: Vec<String>,
    pub node_type: String, // "node" | "hub"
    pub capacity: u64,
    pub region: String,
    pub protocol: u32,
    pub expires_ms: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DescriptorRecord {
    pub descriptor: NodeDescriptor,
    pub sig_b64: String,
    pub ts: u64,
}

pub fn descriptor_signing_bytes(d: &NodeDescriptor, ts: u64) -> Vec<u8> {
    format!(
        "roat/hub/register/v1|{}|{}|{}|{}|{}|{}|{}|{}|{}",
        d.node_id,
        d.signer_pub_b64,
        d.addrs.join(","),
        d.node_type,
        d.capacity,
        d.region,
        d.protocol,
        d.expires_ms,
        ts
    )
    .into_bytes()
}

pub fn heartbeat_signing_bytes(node_id: &str, ts: u64) -> Vec<u8> {
    format!("roat/hub/heartbeat/v1|{node_id}|{ts}").into_bytes()
}

pub fn hub_ack_signing_bytes(kind: &str, hub_ts: u64) -> Vec<u8> {
    format!("roat/hub/ack/v1|{kind}|{hub_ts}").into_bytes()
}

pub fn hub_list_signing_bytes(hub_ts: u64, records: &[DescriptorRecord]) -> Vec<u8> {
    let mut v = format!("roat/hub/list/v1|{hub_ts}|").into_bytes();
    v.extend_from_slice(&serde_json::to_vec(records).unwrap_or_default());
    v
}

pub fn verify_descriptor_record(rec: &DescriptorRecord) -> bool {
    use ed25519_dalek::{Signature, Verifier, VerifyingKey};
    let Ok(pub_raw) = xsro_rs::b64u_decode_strict(&rec.descriptor.signer_pub_b64) else { return false };
    if pub_raw.len() != 32 {
        return false;
    }
    if xsro_rs::b64u_encode(&pub_raw) != rec.descriptor.node_id {
        return false;
    }
    let Ok(sig_raw) = xsro_rs::b64u_decode_strict(&rec.sig_b64) else { return false };
    if sig_raw.len() != 64 {
        return false;
    }
    let Ok(pk) = VerifyingKey::from_bytes(pub_raw.as_slice().try_into().unwrap()) else { return false };
    let sig_arr: [u8; 64] = sig_raw.as_slice().try_into().unwrap();
    pk.verify(
        &descriptor_signing_bytes(&rec.descriptor, rec.ts),
        &Signature::from_bytes(&sig_arr),
    )
    .is_ok()
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HubReq {
    Register { record: DescriptorRecord },
    Heartbeat { node_id: String, ts: u64, sig_b64: String },
    List,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HubResp {
    OkRegister { hub_ts: u64, sig_b64: String },
    OkHeartbeat { hub_ts: u64, sig_b64: String },
    OkList { hub_ts: u64, records: Vec<DescriptorRecord>, sig_b64: String },
    Err { error: String },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct HubConfig {
    pub addr: String,
    pub fingerprint: Option<String>,
}

pub fn parse_hubs_csv(s: &str) -> Vec<HubConfig> {
    s.split(',')
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .map(|part| match part.split_once('@') {
            Some((addr, fp)) if !fp.trim().is_empty() => HubConfig {
                addr: addr.trim().to_string(),
                fingerprint: Some(fp.trim().to_string()),
            },
            Some((addr, _)) => HubConfig {
                addr: addr.trim().to_string(),
                fingerprint: None,
            },
            None => HubConfig {
                addr: part.to_string(),
                fingerprint: None,
            },
        })
        .collect()
}

pub fn load_hubs_file(path: &str) -> Vec<HubConfig> {
    let Ok(raw) = std::fs::read(path) else { return Vec::new() };
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) else { return Vec::new() };
    let Some(arr) = v.as_array() else { return Vec::new() };
    arr.iter()
        .filter_map(|e| {
            if let Some(s) = e.as_str() {
                let mut c = parse_hubs_csv(s);
                c.into_iter().next()
            } else if let Some(o) = e.as_object() {
                Some(HubConfig {
                    addr: o.get("addr")?.as_str()?.to_string(),
                    fingerprint: o.get("fingerprint").and_then(|x| x.as_str()).map(|x| x.to_string()),
                })
            } else {
                None
            }
        })
        .collect()
}

pub fn save_hubs_file(path: &str, hubs: &[HubConfig]) -> Result<(), String> {
    if let Some(parent) = std::path::Path::new(path).parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let v: Vec<serde_json::Value> = hubs
        .iter()
        .map(|h| match &h.fingerprint {
            Some(fp) => serde_json::json!({"addr": h.addr, "fingerprint": fp}),
            None => serde_json::json!({"addr": h.addr}),
        })
        .collect();
    std::fs::write(path, serde_json::to_vec(&v).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::http_relay_url;

    #[test]
    fn http_relay_url_appends_relay_to_bare_origin() {
        assert_eq!(
            http_relay_url("https://roat-cf.example.workers.dev"),
            "https://roat-cf.example.workers.dev/relay"
        );
        assert_eq!(
            http_relay_url("https://roat-cf.example.workers.dev/"),
            "https://roat-cf.example.workers.dev/relay"
        );
        assert_eq!(http_relay_url("http://127.0.0.1:8787"), "http://127.0.0.1:8787/relay");
    }

    #[test]
    fn http_relay_url_keeps_explicit_path() {
        assert_eq!(
            http_relay_url("https://roat-cf.example.workers.dev/relay"),
            "https://roat-cf.example.workers.dev/relay"
        );
        assert_eq!(
            http_relay_url("https://example.com/custom"),
            "https://example.com/custom"
        );
    }
}

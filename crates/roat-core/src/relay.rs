use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Write as _;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::{TcpListener, TcpStream};

use crate::identity::{ed_verify, now_ms};
use crate::proto::{
    read_frame_bytes, write_frame_bytes, ClientReq, RelayResp, StoredMsg, MAX_ENVELOPE_JSON,
};

pub struct RelayConfig {
    pub data_dir: PathBuf,
}

struct RelayState {
    dir: PathBuf,
    registry: BTreeMap<String, String>, // token -> signer_ed_b64
    /// token -> mailbox contents, loaded from disk once and kept in sync
    /// (deposits append one line; deletes rewrite). Avoids re-reading and
    /// re-parsing the whole mailbox file on every request.
    mailboxes: HashMap<String, Vec<Arc<StoredMsg>>>,
}

impl RelayState {
    fn registry_path(&self) -> PathBuf {
        self.dir.join("registry.json")
    }
    fn mailbox_path(&self, token: &str) -> PathBuf {
        self.dir.join("mailboxes").join(format!("{token}.jsonl"))
    }
    fn save_registry(&self) {
        let _ = std::fs::create_dir_all(&self.dir);
        if let Ok(s) = serde_json::to_string(&self.registry) {
            let _ = std::fs::write(self.registry_path(), s);
        }
    }
    fn load_registry(dir: &std::path::Path) -> BTreeMap<String, String> {
        let p = dir.join("registry.json");
        std::fs::read(p)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }
    fn load_mailbox(&self, token: &str) -> Vec<Arc<StoredMsg>> {
        let p = self.mailbox_path(token);
        let Ok(raw) = std::fs::read_to_string(p) else { return Vec::new() };
        raw.lines()
            .filter_map(|l| serde_json::from_str::<StoredMsg>(l).ok())
            .map(Arc::new)
            .collect()
    }
    fn mailbox_arc(&mut self, token: &str) -> &Vec<Arc<StoredMsg>> {
        if !self.mailboxes.contains_key(token) {
            let loaded = self.load_mailbox(token);
            self.mailboxes.insert(token.to_string(), loaded);
        }
        self.mailboxes.get(token).expect("just inserted")
    }
    fn save_mailbox(&self, token: &str, msgs: &[Arc<StoredMsg>]) {
        let p = self.mailbox_path(token);
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut s = String::new();
        for m in msgs {
            if let Ok(l) = serde_json::to_string(&**m) {
                s.push_str(&l);
                s.push('\n');
            }
        }
        let _ = std::fs::write(&p, s);
    }
    fn append_mailbox(&self, token: &str, msg: &StoredMsg) -> std::io::Result<()> {
        let p = self.mailbox_path(token);
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let line = serde_json::to_string(msg)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(p)?;
        f.write_all(line.as_bytes())?;
        f.write_all(b"\n")
    }
}

fn ts_fresh(ts: u64) -> bool {
    let now = now_ms();
    now.abs_diff(ts) < 10 * 60 * 1000
}

async fn handle_conn(stream: TcpStream, state: std::sync::Arc<std::sync::Mutex<RelayState>>) {
    let _ = stream.set_nodelay(true);
    let (mut rd, mut wr) = stream.into_split();
    loop {
        let bytes = match read_frame_bytes(&mut rd).await {
            Ok(Some(b)) => b,
            _ => return,
        };
        let req: ClientReq = match serde_json::from_slice(&bytes) {
            Ok(r) => r,
            Err(e) => {
                let err_bytes = serde_json::to_vec(&RelayResp::Err { error: format!("bad frame: {e}") }).unwrap_or_default();
                let _ = write_frame_bytes(&mut wr, &err_bytes).await;
                continue;
            }
        };
        let resp = handle_req(req, &state);
        let resp_bytes = serde_json::to_vec(&resp).unwrap_or_default();
        if write_frame_bytes(&mut wr, &resp_bytes).await.is_err() {
            return;
        }
    }
}

fn handle_req(req: ClientReq, state_arc: &std::sync::Arc<std::sync::Mutex<RelayState>>) -> RelayResp {
    let mut st = state_arc.lock().unwrap();
    match req {
        ClientReq::Register { token, signer_ed_b64, ts, sig_b64 } => {
            if !ts_fresh(ts) {
                return RelayResp::Err { error: "stale timestamp".into() };
            }
            let msg = crate::proto::register_sig_msg(&token, ts);
            if let Err(e) = ed_verify(&signer_ed_b64, msg.as_bytes(), &sig_b64) {
                return RelayResp::Err { error: e };
            }
            if let Some(existing) = st.registry.get(&token) {
                if existing != &signer_ed_b64 {
                    return RelayResp::Err { error: "mailbox already registered to another key".into() };
                }
            } else {
                st.registry.insert(token, signer_ed_b64);
                st.save_registry();
            }
            RelayResp::OkRegister
        }
        ClientReq::Deposit { token, recipient_signer_ed_b64, envelope } => {
            match st.registry.get(&token) {
                None => return RelayResp::Err { error: "mailbox not registered".into() },
                Some(pubkey) if pubkey != &recipient_signer_ed_b64 => {
                    return RelayResp::Err { error: "recipient signer mismatch".into() }
                }
                _ => {}
            }
            // Envelope JSON size from field lengths (+ fixed key/punct
            // overhead) instead of re-serializing just to measure it.
            let size = envelope.version.to_string().len()
                + envelope.suite.len()
                + envelope.recipient_key_id.len()
                + envelope.sender_key_id.len()
                + envelope.message_id.len()
                + envelope.encapsulation.len()
                + envelope.ciphertext.len()
                + envelope.signature.len()
                + envelope.signature_pq.len()
                + 160;
            if size > MAX_ENVELOPE_JSON {
                return RelayResp::Err { error: "envelope too large".into() };
            }
            let id = envelope.message_id.clone();
            let duplicate = {
                let msgs = st.mailbox_arc(&token);
                if msgs.len() >= 1000 {
                    return RelayResp::Err { error: "mailbox full".into() };
                }
                msgs.iter().any(|m| m.id == id)
            };
            if duplicate {
                return RelayResp::OkDeposit { id };
            }
            let stored = StoredMsg { id: id.clone(), envelope };
            if let Err(e) = st.append_mailbox(&token, &stored) {
                return RelayResp::Err { error: format!("storage error: {e}") };
            }
            st.mailboxes.entry(token.clone()).or_default().push(Arc::new(stored));
            RelayResp::OkDeposit { id }
        }
        ClientReq::Poll { token, ts, sig_b64 } => {
            if !ts_fresh(ts) {
                return RelayResp::Err { error: "stale timestamp".into() };
            }
            let signer = match st.registry.get(&token) {
                Some(s) => s.clone(),
                None => return RelayResp::Err { error: "mailbox not registered".into() },
            };
            let msg = crate::proto::poll_sig_msg(&token, ts);
            if let Err(e) = ed_verify(&signer, msg.as_bytes(), &sig_b64) {
                return RelayResp::Err { error: e };
            }
            let msgs = st.mailbox_arc(&token);
            RelayResp::OkPoll { messages: msgs.iter().map(|m| (**m).clone()).collect() }
        }
        ClientReq::Delete { token, ids, ts, sig_b64 } => {
            if !ts_fresh(ts) {
                return RelayResp::Err { error: "stale timestamp".into() };
            }
            let signer = match st.registry.get(&token) {
                Some(s) => s.clone(),
                None => return RelayResp::Err { error: "mailbox not registered".into() },
            };
            let msg = crate::proto::delete_sig_msg(&token, &ids, ts);
            if let Err(e) = ed_verify(&signer, msg.as_bytes(), &sig_b64) {
                return RelayResp::Err { error: e };
            }
            let drop_ids: HashSet<&str> = ids.iter().map(|s| s.as_str()).collect();
            let kept: Vec<Arc<StoredMsg>> = st
                .mailbox_arc(&token)
                .iter()
                .filter(|m| !drop_ids.contains(m.id.as_str()))
                .cloned()
                .collect();
            st.save_mailbox(&token, &kept);
            st.mailboxes.insert(token.clone(), kept);
            RelayResp::OkDelete { deleted: ids.len() }
        }
    }
}

pub async fn serve_listener(listener: TcpListener, config: RelayConfig) -> std::io::Result<()> {
    std::fs::create_dir_all(&config.data_dir).ok();
    std::fs::create_dir_all(config.data_dir.join("mailboxes")).ok();
    let registry = RelayState::load_registry(&config.data_dir);
    let state = std::sync::Arc::new(std::sync::Mutex::new(RelayState {
        dir: config.data_dir,
        registry,
        mailboxes: HashMap::new(),
    }));
    loop {
        let (stream, _peer) = listener.accept().await?;
        let st = state.clone();
        tokio::spawn(async move {
            let _ = handle_conn(stream, st).await;
        });
    }
}

pub async fn serve(bind: &str, data_dir: &str) -> std::io::Result<()> {
    let listener = TcpListener::bind(bind).await?;
    eprintln!("roat-relayd listening on {bind} data={data_dir}");
    serve_listener(
        listener,
        RelayConfig { data_dir: PathBuf::from(data_dir) },
    )
    .await
}

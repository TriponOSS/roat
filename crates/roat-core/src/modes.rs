//! Server runners shared by both binaries.
//!
//! `roat-backend` and the slim `roat` relay dispatch here, so the hub
//! registration loop exists in exactly one place.

use std::path::PathBuf;
use std::time::Duration;

use crate::proto;
use crate::relay;

/// Everything `run_node` needs; `cli` fills it from flags and the environment.
pub struct NodeOptions {
    pub bind: String,
    pub data_dir: String,
    pub hubs_csv: Option<String>,
    pub node_addr: Option<String>,
    pub capacity: u64,
    pub region: String,
}

/// Everything `run_hub` needs.
pub struct HubOptions {
    pub bind: String,
    pub data_dir: String,
}

/// Serves the relay, registering with the configured hubs in the background.
pub async fn run_node(o: NodeOptions) -> std::io::Result<()> {
    if let Some(hubs_csv) = o.hubs_csv.as_deref() {
        let hubs = proto::parse_hubs_csv(hubs_csv);
        if !hubs.is_empty() {
            let dir = PathBuf::from(&o.data_dir);
            let bind = o.bind.clone();
            let node_addr = o.node_addr.clone();
            let capacity = o.capacity;
            let region = o.region.clone();
            tokio::spawn(async move {
                let seed = match crate::hub::load_or_create_key_file(&dir.join("node.key")) {
                    Ok(s) => s,
                    Err(e) => {
                        eprintln!("[hub] node identity: {e}");
                        return;
                    }
                };
                let advertised = node_addr.unwrap_or_else(|| {
                    if bind.starts_with("0.0.0.0") {
                        "127.0.0.1:4001".to_string()
                    } else {
                        bind.clone()
                    }
                });
                // Register once per hub, then heartbeat every 30s
                // (re-registering that often collides with the hub's
                // per-IP register rate limit). A failed heartbeat
                // falls back to re-register on the next tick.
                let mut registered = vec![false; hubs.len()];
                loop {
                    for (i, hub) in hubs.iter().enumerate() {
                        if registered[i] {
                            match crate::hub::heartbeat_node(
                                hub,
                                &crate::hub::ed25519_pubkey_b64(&seed),
                                &seed,
                            )
                            .await
                            {
                                Ok(()) => {}
                                Err(e) => {
                                    eprintln!("[hub] heartbeat {} failed: {}", hub.addr, e);
                                    registered[i] = false;
                                }
                            }
                        } else {
                            let rec = crate::hub::make_descriptor(
                                &seed,
                                vec![advertised.clone()],
                                "node",
                                capacity,
                                &region,
                                24 * 3600 * 1000,
                            );
                            match crate::hub::register_node(hub, &rec).await {
                                Ok(()) => registered[i] = true,
                                Err(e) => {
                                    eprintln!("[hub] register {} failed: {}", hub.addr, e);
                                }
                            }
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(30)).await;
                }
            });
        }
    }
    relay::serve(&o.bind, &o.data_dir).await
}

/// Serves the hub directory.
pub async fn run_hub(o: HubOptions) -> std::io::Result<()> {
    crate::hub::serve_hub(&o.bind, &o.data_dir).await
}

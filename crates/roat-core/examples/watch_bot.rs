use roat_core::engine::Core;
use roat_core::identity::Identity;
use roat_core::proto::RelayNode;
use roat_core::state::{create_random_state_key, load_sealed_v2_device, save_sealed_v2, AppState};
use std::collections::HashSet;
use std::io::Write;
use std::path::PathBuf;

fn write_0600(path: &PathBuf, data: &[u8]) {
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    if let Ok(mut f) = opts.open(path) {
        let _ = f.write_all(data);
    }
}

fn reply_text(body: &str) -> String {
    let low = body.to_lowercase();
    let clipped: String = body.chars().take(200).collect();
    if low.contains("hello") || low.trim() == "hi" {
        "Hello! Fable bot here, got you loud and clear. This reply came back through the local roat relay.".into()
    } else if low.contains("ping") || low.contains("latency") {
        "Pong. Your message reached my mailbox sealed, and this reply took the same path back. Try sending another one and watch the bubbles.".into()
    } else if low.contains("who are you") || low.contains("who r u") {
        "I am the roat test bot running on this machine. My identity is a seed phrase in bot-data, same crypto as the app: xsro sealed DMs via a local relay mailbox.".into()
    } else {
        format!("Got it: \"{clipped}\" - fable bot replying live via roat relay.")
    }
}

#[tokio::main]
async fn main() {
    let dir = PathBuf::from(std::env::var("ROAT_BOT_DIR").unwrap_or_else(|_| "bot-data".into()));
    std::fs::create_dir_all(&dir).ok();
    let addr = std::env::var("ROAT_BOT_ADDR").unwrap_or_else(|_| "127.0.0.1:4001".into());
    let nodes = vec![RelayNode {
        id: "local".into(),
        addr: addr.clone(),
    }];

    // identity: phrase file (create once)
    let phrase_path = dir.join("phrase.txt");
    let phrase = if phrase_path.exists() {
        std::fs::read_to_string(&phrase_path)
            .unwrap_or_default()
            .trim()
            .to_string()
    } else {
        let p = Identity::generate_phrase_only().expect("phrase gen");
        write_0600(&phrase_path, p.as_bytes());
        p
    };
    let identity = Identity::from_phrase(&phrase).expect("bot identity from phrase");

    // device key (raw 32 bytes)
    let dev_path = dir.join("device.key");
    let device_key: [u8; 32] = if dev_path.exists() {
        let raw = std::fs::read(&dev_path).unwrap_or_default();
        let mut k = [0u8; 32];
        if raw.len() == 32 {
            k.copy_from_slice(&raw);
        } else {
            getrandom::fill(&mut k).expect("rng");
            write_0600(&dev_path, &k);
        }
        k
    } else {
        let mut k = [0u8; 32];
        getrandom::fill(&mut k).expect("rng");
        write_0600(&dev_path, &k);
        k
    };

    // state: load sealed v2 via device key, or start fresh
    let sealed_path = dir.join("state.sealed").to_string_lossy().to_string();
    let (mut core, state_key) = match load_sealed_v2_device(&sealed_path, &device_key) {
        Ok((state, sk)) => {
            println!("BOT_SESSION_LOADED userid={}", identity.userid);
            (Core::new(identity, state, nodes), sk)
        }
        Err(_) => {
            println!("BOT_SESSION_NEW userid={}", identity.userid);
            (
                Core::new(identity, AppState::default(), nodes),
                create_random_state_key(),
            )
        }
    };
    core.state.display_name = "fable bot".into();

    let card = core.my_card_json();
    write_0600(&dir.join("contact-card.txt"), card.as_bytes());
    println!("BOT_CARD_FILE {}", dir.join("contact-card.txt").display());
    println!("BOT_USERID {}", core.identity.userid);
    std::io::stdout().flush().ok();

    let mut seen: HashSet<String> = HashSet::new();
    for msgs in core.state.history.values() {
        for m in msgs {
            seen.insert(m.id.clone());
        }
    }
    let mut last_card = String::new();
    loop {
        // pick up the user's card if they dropped it in bot-data/user-card.txt
        let card_path = dir.join("user-card.txt");
        if let Ok(content) = std::fs::read_to_string(&card_path) {
            let content = content.trim().to_string();
            if !content.is_empty() && content != last_card {
                last_card = content.clone();
                match core.add_contact(&content, "user") {
                    Ok(c) => println!("BOT_ADDED_USER {}", c.userid),
                    Err(e) => println!("BOT_ADD_USER_FAILED {e}"),
                }
            }
        }
        let processed = core.poll_all().await.unwrap_or(0);
        // collect new incoming messages first (no borrow across awaits)
        let mut fresh: Vec<(String, roat_core::state::HistoryMsg)> = Vec::new();
        for (conv, msgs) in &core.state.history {
            for m in msgs {
                if m.dir == "in" && !seen.contains(&m.id) {
                    fresh.push((conv.clone(), m.clone()));
                }
            }
        }
        let had_fresh = !fresh.is_empty();
        for (conv, m) in fresh {
            seen.insert(m.id.clone());
            let Some(from) = m.from_userid.clone() else {
                continue;
            };
            if m.deleted {
                continue;
            }
            println!("BOT_GOT_DM id={} body_len={}", m.id, m.body.len());
            let _ = core.send_reaction(&conv, &m.id, "👍").await;
            let reply = reply_text(&m.body);
            match core.send_dm(&from, &reply).await {
                Ok(_) => println!("BOT_REPLIED reply_len={}", reply.len()),
                Err(e) => println!("BOT_REPLY_FAILED {e}"),
            }
        }
        if processed > 0 || had_fresh {
            let _ = save_sealed_v2(
                &sealed_path,
                &state_key,
                &core.identity.entropy,
                &device_key,
                &core.state,
            );
        }
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    }
}

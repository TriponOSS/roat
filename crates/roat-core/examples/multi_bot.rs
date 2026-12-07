use roat_core::engine::Core;
use roat_core::identity::Identity;
use roat_core::proto::RelayNode;
use roat_core::state::{
    create_random_state_key, load_sealed_v2_device, load_sealed_v2_seed, save_sealed_v2, AppState,
    FileData,
};
use std::time::Instant;

fn ms(t: Instant) -> u128 {
    t.elapsed().as_millis()
}

#[tokio::main]
async fn main() {
    let addr = std::env::var("ROAT_LIVE_ADDR").expect("ROAT_LIVE_ADDR");
    let nodes = vec![RelayNode {
        id: "bots".into(),
        addr,
    }];
    let mut timings: Vec<(String, u128)> = Vec::new();
    let log = |label: &str, v: u128, timings: &mut Vec<(String, u128)>| {
        println!("{label:44} {v:>6} ms");
        timings.push((label.to_string(), v));
    };

    // ---- registration: phrase -> identity, per bot ----
    let mut bots: Vec<(String, Core, String)> = Vec::new(); // (name, core, phrase)
    for name in ["alice", "bob", "carol"] {
        let t = Instant::now();
        let phrase = Identity::generate_phrase_only().unwrap();
        log(&format!("{name} phrase_generate"), ms(t), &mut timings);
        let t = Instant::now();
        let identity = Identity::from_phrase(&phrase).unwrap();
        log(&format!("{name} identity_derive"), ms(t), &mut timings);
        println!("{name} userid: {}", identity.userid);
        let mut core = Core::new(identity, AppState::default(), nodes.clone());
        core.state.display_name = format!("{name} bot");
        bots.push((name.to_string(), core, phrase));
    }
    // cross-add cards (all pairs)
    let cards: Vec<String> = bots.iter().map(|(_, c, _)| c.my_card_json()).collect();
    for i in 0..3 {
        for j in 0..3 {
            if i != j {
                let other_name = bots[j].0.clone();
                bots[i].1.add_contact(&cards[j], &other_name).unwrap();
            }
        }
    }
    let t = Instant::now();
    for (_, bot, _) in &mut bots {
        bot.poll_all().await.unwrap(); // registers mailbox on relay
    }
    log("3 bots register_mailbox(poll)", ms(t), &mut timings);

    let idx = |bots: &Vec<(String, Core, String)>, name: &str| -> usize {
        bots.iter().position(|(n, _, _)| n == name).unwrap()
    };

    // ---- pairwise DMs with delivery latency ----
    let mut first_dm_id = String::new();
    for (from_name, to_name) in [("alice", "bob"), ("bob", "carol"), ("carol", "alice")] {
        let from = idx(&bots, from_name);
        let to = idx(&bots, to_name);
        let to_id = bots[to].1.identity.userid.clone();
        let body = format!("hello {to_name}, from {from_name}");
        let t = Instant::now();
        let msgid = bots[from].1.send_dm(&to_id, &body).await.unwrap();
        if from_name == "alice" {
            first_dm_id = msgid.clone();
        }
        bots[to].1.poll_all().await.unwrap();
        let d = ms(t);
        let hist = bots[to]
            .1
            .state
            .history
            .get(&bots[from].1.identity.userid)
            .cloned()
            .unwrap_or_default();
        assert!(
            hist.iter().any(|m| m.id == msgid && m.body == body),
            "dm {from_name}->{to_name} delivered"
        );
        log(
            &format!("dm {from_name}->{to_name} send+deliver"),
            d,
            &mut timings,
        );
    }

    // ---- feature pass alice -> bob ----
    let (alice_i, bob_i, carol_i) = (idx(&bots, "alice"), idx(&bots, "bob"), idx(&bots, "carol"));
    let bob_id = bots[bob_i].1.identity.userid.clone();
    let alice_id = bots[alice_i].1.identity.userid.clone();
    let carol_id = bots[carol_i].1.identity.userid.clone();

    let t = Instant::now();
    bots[alice_i]
        .1
        .send_edit(&bob_id, &first_dm_id, "hello bob (edited)", vec![])
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    let m = bots[bob_i]
        .1
        .state
        .history
        .get(&alice_id)
        .unwrap()
        .iter()
        .find(|m| m.id == first_dm_id)
        .unwrap()
        .clone();
    assert_eq!(m.body, "hello bob (edited)");
    assert!(m.edited);
    log("dm edit propagate", ms(t), &mut timings);

    let t = Instant::now();
    bots[alice_i]
        .1
        .send_reaction(&bob_id, &first_dm_id, "👍")
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    let m = bots[bob_i]
        .1
        .state
        .history
        .get(&alice_id)
        .unwrap()
        .iter()
        .find(|m| m.id == first_dm_id)
        .unwrap()
        .clone();
    assert_eq!(m.reactions.get(&alice_id).map(|s| s.as_str()), Some("👍"));
    log("dm reaction propagate", ms(t), &mut timings);

    let t = Instant::now();
    let reply_id = bots[alice_i]
        .1
        .send_dm_rich(
            &bob_id,
            "replying to that",
            Some(&first_dm_id),
            None,
            None,
            vec![],
        )
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    let rm = bots[bob_i]
        .1
        .state
        .history
        .get(&alice_id)
        .unwrap()
        .iter()
        .find(|m| m.id == reply_id)
        .unwrap()
        .clone();
    assert_eq!(rm.reply_to.as_deref(), Some(first_dm_id.as_str()));
    log("dm reply propagate", ms(t), &mut timings);

    let t = Instant::now();
    let file_id = bots[alice_i]
        .1
        .send_dm_rich(
            &bob_id,
            "see attached",
            None,
            Some(FileData {
                name: "hello.txt".into(),
                mime: "text/plain".into(),
                size: 13,
                data_b64: "ZmlsZS1jb250ZW50IQ".into(),
            }),
            None,
            vec![],
        )
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    let fm = bots[bob_i]
        .1
        .state
        .history
        .get(&alice_id)
        .unwrap()
        .iter()
        .find(|m| m.id == file_id)
        .unwrap()
        .clone();
    assert_eq!(fm.file.as_ref().map(|f| f.name.as_str()), Some("hello.txt"));
    log("dm file(13B) propagate", ms(t), &mut timings);

    let t = Instant::now();
    bots[alice_i].1.send_typing(&bob_id).await.unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    assert!(bots[bob_i].1.typing.contains_key(&alice_id));
    log("typing indicator propagate", ms(t), &mut timings);

    let t = Instant::now();
    bots[alice_i]
        .1
        .forward_message(&bob_id, &first_dm_id, &carol_id)
        .await
        .unwrap();
    bots[carol_i].1.poll_all().await.unwrap();
    let chist = bots[carol_i]
        .1
        .state
        .history
        .get(&alice_id)
        .cloned()
        .unwrap_or_default();
    let fwd = chist
        .iter()
        .find(|m| m.forward_from.as_deref() == Some(alice_id.as_str()))
        .expect("forwarded msg");
    assert!(fwd.body.contains("edited"));
    log("dm forward alice->carol", ms(t), &mut timings);

    let t = Instant::now();
    bots[alice_i]
        .1
        .send_delete(&bob_id, &reply_id)
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    let dm = bots[bob_i]
        .1
        .state
        .history
        .get(&alice_id)
        .unwrap()
        .iter()
        .find(|m| m.id == reply_id)
        .unwrap()
        .clone();
    assert!(dm.deleted);
    log("dm delete propagate", ms(t), &mut timings);

    // ---- group lifecycle ----
    let t = Instant::now();
    let gid = bots[alice_i]
        .1
        .create_group("ops room", &[bob_id.clone(), carol_id.clone()])
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    bots[carol_i].1.poll_all().await.unwrap();
    bots[bob_i].1.accept_group(&gid).unwrap();
    bots[carol_i].1.accept_group(&gid).unwrap();
    log("group create+invites+accepts", ms(t), &mut timings);

    let t = Instant::now();
    bots[alice_i]
        .1
        .send_group(&gid, "ops standup notes")
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    bots[carol_i].1.poll_all().await.unwrap();
    for b in [bob_i, carol_i] {
        let gh = bots[b]
            .1
            .state
            .history
            .get(&format!("group:{gid}"))
            .cloned()
            .unwrap_or_default();
        assert!(gh.iter().any(|m| m.body == "ops standup notes"));
    }
    log("group msg alice->bob+carol", ms(t), &mut timings);

    let t = Instant::now();
    bots[alice_i]
        .1
        .remove_member(&gid, &carol_id)
        .await
        .unwrap();
    bots[alice_i]
        .1
        .send_group(&gid, "after removal")
        .await
        .unwrap();
    bots[bob_i].1.poll_all().await.unwrap();
    bots[carol_i].1.poll_all().await.unwrap();
    let bh = bots[bob_i]
        .1
        .state
        .history
        .get(&format!("group:{gid}"))
        .cloned()
        .unwrap_or_default();
    let ch = bots[carol_i]
        .1
        .state
        .history
        .get(&format!("group:{gid}"))
        .cloned()
        .unwrap_or_default();
    assert!(bh.iter().any(|m| m.body == "after removal"));
    assert!(!ch.iter().any(|m| m.body == "after removal"));
    log("group remove member + msg", ms(t), &mut timings);

    // ---- pin / archive ----
    bots[alice_i].1.set_pinned(&bob_id, true);
    bots[alice_i].1.set_archived(&carol_id, true);
    assert!(bots[alice_i].1.state.pinned.contains(&bob_id));
    assert!(bots[alice_i].1.state.archived.contains(&carol_id));
    println!("pin/archive: ok");

    // ---- sealed persistence: save, device auto-unlock load, seed load, restore ----
    let path = std::env::temp_dir()
        .join("roat-multibot.sealed")
        .to_string_lossy()
        .to_string();
    let device_key = [99u8; 32];
    let state_key = create_random_state_key();
    bots[alice_i].1.state.lock_enabled = true;
    bots[alice_i].1.state.lock_timeout_sec = 300;
    let t = Instant::now();
    save_sealed_v2(
        &path,
        &state_key,
        &bots[alice_i].1.identity.entropy,
        &device_key,
        &bots[alice_i].1.state,
    )
    .unwrap();
    log("sealed v2 save", ms(t), &mut timings);

    let t = Instant::now();
    let (loaded, sk) = load_sealed_v2_device(&path, &device_key).unwrap();
    assert_eq!(sk, state_key);
    assert!(loaded.lock_enabled && loaded.lock_timeout_sec == 300);
    assert_eq!(loaded.display_name, "alice bot");
    log("auto-unlock load (device key)", ms(t), &mut timings);

    let t = Instant::now();
    let (loaded2, _) = load_sealed_v2_seed(&path, &bots[alice_i].1.identity.entropy).unwrap();
    assert_eq!(loaded2.display_name, "alice bot");
    log("phrase unlock load (seed key)", ms(t), &mut timings);

    let t = Instant::now();
    let restored = Identity::from_phrase(&bots[alice_i].2).unwrap();
    assert_eq!(restored.userid, bots[alice_i].1.identity.userid);
    log("restore identity from phrase", ms(t), &mut timings);

    let total: u128 = timings.iter().map(|(_, v)| *v).sum();
    println!("----");
    for (label, v) in &timings {
        println!("{label:44} {v:>6} ms");
    }
    println!("TOTAL measured: {total} ms");
    println!("ALL BOT CHECKS PASSED");
}

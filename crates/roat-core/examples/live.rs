use roat_core::engine::Core;
use roat_core::identity::Identity;
use roat_core::proto::RelayNode;
use roat_core::state::AppState;

// Live proof: ROAT_LIVE_ADDR=127.0.0.1:4001 cargo run --example live
#[tokio::main]
async fn main() {
    let addr = std::env::var("ROAT_LIVE_ADDR").expect("ROAT_LIVE_ADDR");
    let nodes = vec![RelayNode {
        id: "live".into(),
        addr,
    }];
    let alice_id = Identity::from_entropy(&[7u8; 32]).unwrap();
    let bob_id = Identity::from_entropy(&[9u8; 32]).unwrap();
    println!("alice userid: {}", alice_id.userid);
    println!("bob   userid: {}", bob_id.userid);
    let mut alice = Core::new(alice_id, AppState::default(), nodes.clone());
    let mut bob = Core::new(bob_id, AppState::default(), nodes.clone());
    let ac = alice.my_card_json();
    let bc = bob.my_card_json();
    alice.add_contact(&bc, "bob").unwrap();
    bob.add_contact(&ac, "alice").unwrap();
    alice.poll_all().await.unwrap();
    bob.poll_all().await.unwrap();
    println!("both registered mailboxes");

    let bob_id_str = bob.identity.userid.clone();
    let alice_id_str = alice.identity.userid.clone();
    let msgid = alice
        .send_dm(&bob_id_str, "live hello over the VPS relay")
        .await
        .unwrap();
    println!(
        "alice sent dm {msgid}, outbox left: {}",
        alice.state.outbox.len()
    );
    let n = bob.poll_all().await.unwrap();
    println!("bob polled, processed {n}");
    let hist = bob
        .state
        .history
        .get(&alice_id_str)
        .cloned()
        .unwrap_or_default();
    for m in &hist {
        println!("bob history [{}] {}", m.dir, m.body);
    }
    assert!(hist.iter().any(|m| m.body.contains("live hello")));

    alice.poll_all().await.unwrap();
    let ahist = alice
        .state
        .history
        .get(&bob_id_str)
        .cloned()
        .unwrap_or_default();
    let delivered = ahist
        .iter()
        .find(|m| m.id == msgid)
        .map(|m| m.delivered)
        .unwrap_or(false);
    println!("alice sees delivered={delivered}");
    assert!(delivered);

    let gid = alice
        .create_group("live group", std::slice::from_ref(&bob_id_str))
        .await
        .unwrap();
    bob.poll_all().await.unwrap();
    bob.accept_group(&gid).unwrap();
    alice.send_group(&gid, "live group hello").await.unwrap();
    bob.poll_all().await.unwrap();
    let ghist = bob
        .state
        .history
        .get(&format!("group:{gid}"))
        .cloned()
        .unwrap_or_default();
    for m in &ghist {
        println!("bob group [{}] {}", m.dir, m.body);
    }
    assert!(ghist.iter().any(|m| m.body == "live group hello"));
    println!("LIVE OK");
}

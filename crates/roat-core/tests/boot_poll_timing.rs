use roat_core::engine::Core;
use roat_core::identity::Identity;
use roat_core::proto::RelayNode;
use roat_core::state::AppState;
use std::time::Instant;
use tokio::io::AsyncReadExt;
use tokio::net::TcpListener;

/// Three "relays" that accept a TCP connection, wait 2s, then close
/// without answering. poll_all must not pay that delay per node:
/// register (and fetch) run concurrently, so the whole round costs
/// roughly one delay, not three sequential ones. This is the boot-path
/// regression behind slow/black startup with a dead relay configured.
#[tokio::test]
async fn poll_all_register_is_concurrent() {
    let mut nodes = Vec::new();
    for i in 0..3 {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        tokio::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((mut stream, _)) => {
                        tokio::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                            let mut buf = [0u8; 64];
                            let _ = stream.read(&mut buf).await;
                            drop(stream);
                        });
                    }
                    Err(_) => break,
                }
            }
        });
        nodes.push(RelayNode {
            id: format!("slow-{i}"),
            addr,
        });
    }

    let identity = Identity::from_entropy(&[77u8; 32]).unwrap();
    let mut core = Core::new(identity, AppState::default(), nodes);
    let start = Instant::now();
    let _ = core.poll_all().await;
    let elapsed = start.elapsed();
    assert!(
        elapsed < std::time::Duration::from_secs(6),
        "poll_all over 3 slow nodes took {elapsed:?} — register/fetch must be concurrent (sequential would be ~8s+)"
    );
}

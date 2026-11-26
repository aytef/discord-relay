//! Prüfprogramm ohne Windows: koppelt sich mit dem Bot und sendet einen Testton so, wie die App es täte.
//! RELAY_URL=ws://127.0.0.1:8790/relay RELAY_CODE=ABCD-EFGH SECONDS=5 cargo run -p relay-core --example probe
use relay_core::audio::{apply_gain, Framer, OpusEncoder, CHANNELS, SAMPLE_RATE};
use relay_core::client::{run, Channels, Credential, Event, AUDIO_QUEUE};
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, watch};

#[tokio::main]
async fn main() {
    let url = relay_core::protocol::check_url(&std::env::var("RELAY_URL").expect("RELAY_URL"))
        .expect("Adresse");
    let code = std::env::var("RELAY_CODE").expect("RELAY_CODE");
    let seconds: u64 = std::env::var("SECONDS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(5);
    let (streaming_tx, streaming) = watch::channel(false);
    let (audio_tx, audio) = mpsc::channel(AUDIO_QUEUE);
    let (_commands_tx, commands) = mpsc::channel(4);
    let (stop_tx, stop) = watch::channel(false);
    let (events, mut inbox) = mpsc::unbounded_channel();
    let connection = tokio::spawn(run(
        url,
        Credential::Code(code),
        Channels {
            streaming,
            audio,
            commands,
            stop,
            events,
        },
    ));
    let printer = tokio::spawn(async move {
        let mut last = None;
        while let Some(e) = inbox.recv().await {
            match e {
                Event::Paired(_) => println!("event paired"),
                Event::Status(s) => last = Some(s),
                other => println!("event {other:?}"),
            }
        }
        println!("letzter Status: {last:?}");
    });
    streaming_tx.send(true).unwrap();

    // „Aufnahme“: alle 10 ms ein Stück; zwischen Sekunde 2 und 3 Funkstille wie bei pausierter Musik
    let started = Instant::now();
    let mut framer = Framer::new(started);
    let mut encoder = OpusEncoder::new(128).unwrap();
    let mut produced = 0u64;
    let mut tick = tokio::time::interval(Duration::from_millis(10));
    let (mut sent, mut discarded) = (0u32, 0u32);
    while started.elapsed() < Duration::from_secs(seconds) {
        tick.tick().await;
        let now = Instant::now();
        let due = (started.elapsed().as_secs_f64() * SAMPLE_RATE as f64) as u64;
        let quiet = (2..3).contains(&started.elapsed().as_secs());
        let mut chunk = Vec::new();
        while produced < due {
            if !quiet {
                let v = (produced as f32 * 440.0 * std::f32::consts::TAU / SAMPLE_RATE as f32)
                    .sin()
                    * 0.3;
                chunk.extend(std::iter::repeat_n(v, CHANNELS));
            }
            produced += 1;
        }
        let mut frames = framer.push(&chunk, now);
        frames.extend(framer.tick(now));
        for mut frame in frames {
            apply_gain(&mut frame, 0.8);
            if audio_tx.try_send(encoder.encode(&frame).unwrap()).is_ok() {
                sent += 1
            } else {
                discarded += 1
            }
        }
    }
    streaming_tx.send(false).unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    stop_tx.send(true).unwrap();
    connection.await.unwrap();
    printer.await.unwrap();
    println!("erzeugt: {sent} Pakete in die Warteschlange, {discarded} verworfen");
}
